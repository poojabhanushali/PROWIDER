import 'dotenv/config';
import crypto from 'crypto';
import express, { type NextFunction, type Request, type Response } from 'express';
import rateLimit from 'express-rate-limit';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import { z } from 'zod';
import { allocateLeadById, expireSubscriptions, reconcilePendingLeads } from './server/allocation.ts';
import { authenticateRequest, getRequestUser, requireAdmin, requireUser } from './server/auth.ts';
import { adminDb, adminInitError, isAdminConfigured } from './server/firebaseAdmin.ts';
import { processNotificationQueue, smtpConfigured } from './server/notifications.ts';
import {
  extendSubscription,
  getAdminMetrics,
  getProviderSummary,
  linkProviderAccount,
  updateAssignmentStatusByServer,
} from './server/operations.ts';
import { createPendingPayment, PaymentError, processPaymentFailure, processPaymentSuccess } from './server/payments.ts';
import {
  addSseClient,
  broadcastAdminEvent,
  broadcastProviderEvent,
  closeAllSseClients,
  removeSseClient,
  sseClientCount,
} from './server/sse.ts';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = Number(process.env.PORT || 3000);
const IS_PROD = process.env.NODE_ENV === 'production';

const configuredWebhookSecret = process.env.PAYMENT_WEBHOOK_SECRET?.trim();
if (IS_PROD && !configuredWebhookSecret) {
  console.error(
    JSON.stringify({
      level: 'error',
      event: 'startup_failed',
      message: 'PAYMENT_WEBHOOK_SECRET is required in production.',
    })
  );
  process.exit(1);
}
const WEBHOOK_SECRET = configuredWebhookSecret || crypto.randomBytes(32).toString('hex');

const ALLOWED_CITIES = ['Surat', 'Ahmedabad', 'Vadodara', 'Rajkot', 'Mumbai', 'Pune'] as const;
const ALLOWED_SERVICES = ['service-1', 'service-2', 'service-3'] as const;

const leadSchema = z.object({
  customerName: z.string().trim().min(2).max(120),
  mobile: z
    .string()
    .trim()
    .min(1)
    .max(20)
    .refine((val) => /^[\d\s+\-()]+$/.test(val), {
      message: 'Mobile number may only contain digits and standard formatting (+, -, spaces, parentheses).',
    })
    .transform((val) => {
      const digits = val.replace(/\D/g, '');
      return digits.length === 12 && digits.startsWith('91') ? digits.slice(2) : digits;
    })
    .refine((digits) => /^\d{10}$/.test(digits), {
      message: 'Mobile number must contain exactly 10 digits (optional +91 prefix allowed).',
    }),
  city: z.enum(ALLOWED_CITIES),
  serviceId: z.enum(ALLOWED_SERVICES),
  description: z.string().trim().min(10).max(1000),
});

const subscribeSchema = z.object({
  providerId: z.string().regex(/^[a-zA-Z0-9_-]{1,64}$/),
  amount: z.number().positive().max(1_000_000),
  currency: z.string().length(3).transform((c) => c.toUpperCase()),
});

const webhookPayloadSchema = z.object({
  eventId: z.string().regex(/^[a-zA-Z0-9_-]{1,128}$/),
  paymentId: z.string().regex(/^[a-zA-Z0-9_-]{1,128}$/),
  providerId: z.string().regex(/^[a-zA-Z0-9_-]{1,64}$/),
  amount: z.number().nonnegative().max(1_000_000).optional(),
  currency: z.string().length(3).optional(),
  reason: z.string().max(300).optional(),
});

const assignmentStatusSchema = z.object({
  status: z.enum(['accepted', 'rejected', 'completed']),
  rejectionReason: z.string().max(300).optional(),
});

function logJson(level: 'info' | 'warn' | 'error', event: string, meta?: Record<string, unknown>) {
  const entry = { level, event, timestamp: new Date().toISOString(), ...meta };
  console.log(JSON.stringify(entry));
}

function verifyHmacSignature(rawBody: Buffer, providedHeader: string | undefined): boolean {
  if (!providedHeader || !providedHeader.trim()) return false;
  const normalizedProvided = providedHeader.trim().replace(/^sha256=/i, '');
  if (!/^[a-fA-F0-9]{64}$/.test(normalizedProvided)) return false;
  const expectedHex = crypto.createHmac('sha256', WEBHOOK_SECRET).update(rawBody).digest('hex');
  const providedBuf = Buffer.from(normalizedProvided, 'hex');
  const expectedBuf = Buffer.from(expectedHex, 'hex');
  if (providedBuf.length !== expectedBuf.length) return false;
  return crypto.timingSafeEqual(providedBuf, expectedBuf);
}

function rawWebhookBody(req: Request): Buffer | null {
  return Buffer.isBuffer(req.body) ? req.body : null;
}

function leadReference(leadId: string): string {
  return crypto.createHash('sha256').update(leadId).digest('hex').slice(0, 12);
}

function asyncHandler(
  fn: (req: Request, res: Response, next: NextFunction) => Promise<void>
): (req: Request, res: Response, next: NextFunction) => void {
  return (req, res, next) => {
    fn(req, res, next).catch(next);
  };
}

function sendServiceError(res: Response, error: unknown): boolean {
  if (error instanceof PaymentError) {
    res.status(error.status).json({ ok: false, error: error.message, code: error.code });
    return true;
  }
  return false;
}

const app = express();
app.disable('x-powered-by');
app.set('trust proxy', 1);

const CSP_PROD = [
  "default-src 'self'",
  "script-src 'self' https://apis.google.com https://www.gstatic.com",
  "style-src 'self' 'unsafe-inline' https://fonts.googleapis.com",
  'font-src https://fonts.gstatic.com',
  'img-src https: self data:',
  "connect-src 'self' https://*.googleapis.com https://*.firebaseio.com wss://*.firebaseio.com https://securetoken.googleapis.com https://identitytoolkit.googleapis.com https://fonts.googleapis.com https://fonts.gstatic.com",
  'frame-src https://*.firebaseapp.com https://accounts.google.com',
  "object-src 'none'",
  "base-uri 'self'",
  "form-action 'self'",
].join('; ');

const CSP_DEV = [
  "default-src 'self'",
  "script-src 'self' 'unsafe-inline' 'unsafe-eval'",
  "style-src 'self' 'unsafe-inline' https://fonts.googleapis.com",
  'font-src https://fonts.gstatic.com',
  'img-src https: self data:',
  "connect-src 'self' ws: wss: https://*.googleapis.com https://*.firebaseio.com https://fonts.googleapis.com https://fonts.gstatic.com",
  'frame-src https://*.firebaseapp.com https://accounts.google.com',
  "object-src 'none'",
  "base-uri 'self'",
].join('; ');

app.use((_req, res, next) => {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
  res.setHeader('X-Frame-Options', 'DENY');
  res.setHeader('Permissions-Policy', 'camera=(), microphone=(), geolocation=()');
  res.setHeader('Strict-Transport-Security', 'max-age=15552000; includeSubDomains');
  res.setHeader('Content-Security-Policy', IS_PROD ? CSP_PROD : CSP_DEV);
  next();
});

app.use('/api/webhook', express.raw({ type: 'application/json', limit: '64kb' }));
app.use(express.json({ limit: '64kb' }));

const rateLimitMessage = { ok: false, error: 'Too many requests. Please retry later.' };
const makeLimiter = (max: number) =>
  rateLimit({
    windowMs: 60_000,
    max,
    standardHeaders: true,
    legacyHeaders: false,
    message: rateLimitMessage,
    validate: { trustProxy: false, xForwardedForHeader: false },
  });

const leadLimiter = makeLimiter(Number(process.env.RATE_LIMIT_LEADS || 60));
const subscribeLimiter = makeLimiter(Number(process.env.RATE_LIMIT_SUBSCRIBE || 10));
const webhookLimiter = makeLimiter(Number(process.env.RATE_LIMIT_WEBHOOK || 120));
const eventsLimiter = makeLimiter(Number(process.env.RATE_LIMIT_EVENTS || 30));
const adminLimiter = makeLimiter(Number(process.env.RATE_LIMIT_ADMIN || 120));

// Health check
app.get('/api/health', (_req, res) => {
  const hasConfig = fs.existsSync(path.resolve(__dirname, 'firebase-applet-config.json'));
  res.status(200).json({
    ok: true,
    service: 'prowider-api',
    timestamp: new Date().toISOString(),
    uptimeSeconds: Math.floor(process.uptime()),
    sseClients: sseClientCount(),
    firestoreConfigured: hasConfig,
    adminSdkConfigured: isAdminConfigured,
    adminSdkError: adminInitError,
    smtpConfigured: smtpConfigured(),
    webhookSecretConfigured: Boolean(process.env.PAYMENT_WEBHOOK_SECRET?.trim()),
  });
});

// Authenticated Server-Sent Events stream
app.get('/api/events', eventsLimiter, asyncHandler(async (req, res) => {
  const user = await authenticateRequest(req);
  if (!user) {
    res.status(401).json({ ok: false, error: 'Authentication required' });
    return;
  }

  res.setHeader('Content-Type', 'text/event-stream');
  res.setHeader('Cache-Control', 'no-cache, no-transform');
  res.setHeader('Connection', 'keep-alive');
  res.flushHeaders();

  addSseClient({ res, uid: user.uid, isAdmin: user.isAdmin, providerId: user.providerId });
  res.write(`event: connected\ndata: ${JSON.stringify({ timestamp: new Date().toISOString() })}\n\n`);

  const heartbeat = setInterval(() => {
    try {
      res.write(': heartbeat\n\n');
    } catch {
      clearInterval(heartbeat);
      removeSseClient(res);
    }
  }, 25_000);

  req.on('close', () => {
    clearInterval(heartbeat);
    removeSseClient(res);
  });
}));

function scheduleAllocationRetry(leadId: string, attempt = 1): void {
  if (!isAdminConfigured || attempt > 3) return;
  const timer = setTimeout(() => {
    void allocateLeadById(leadId)
      .then((result) => {
        if (result.status === 'missing') scheduleAllocationRetry(leadId, attempt + 1);
      })
      .catch(() => undefined);
  }, 1500 * attempt);
  timer.unref?.();
}

// Lead validation + automatic allocation
app.post('/api/leads', leadLimiter, asyncHandler(async (req, res) => {
  const parsed = leadSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({
      ok: false,
      error: 'Validation failed',
      details: parsed.error.issues.map((issue) => ({
        field: issue.path.join('.'),
        message: issue.message,
      })),
    });
    return;
  }

  const { customerName, mobile, city, serviceId, description } = parsed.data;
  const leadId = `${mobile}_${serviceId}`;
  const leadRef = leadReference(leadId);

  let allocation: { status: string; assignedProviderIds?: string[]; reason?: string } = {
    status: 'not_configured',
  };

  if (isAdminConfigured) {
    try {
      allocation = await allocateLeadById(leadId);
      if (allocation.status === 'missing') scheduleAllocationRetry(leadId);
    } catch (error) {
      allocation = {
        status: 'deferred',
        reason: error instanceof Error ? error.message.slice(0, 200) : 'Allocation error',
      };
    }
  }

  logJson('info', 'lead_validated', { leadRef, serviceId, city, allocationStatus: allocation.status });
  broadcastAdminEvent('lead:submitted', {
    leadRef,
    serviceId,
    city,
    allocationStatus: allocation.status,
    timestamp: new Date().toISOString(),
  });

  res.status(200).json({
    ok: true,
    lead: {
      id: leadId,
      customerName,
      normalizedMobile: mobile,
      city,
      serviceId,
      descriptionLength: description.length,
    },
    persistence: 'firestore_client_transaction',
    allocation,
  });
}));

// Create a durable pending subscription payment
app.post('/api/subscribe', subscribeLimiter, requireUser, asyncHandler(async (req, res) => {
  const parsed = subscribeSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({
      ok: false,
      error: 'Invalid subscription request',
      details: parsed.error.issues.map((issue) => ({
        field: issue.path.join('.'),
        message: issue.message,
      })),
    });
    return;
  }

  const user = getRequestUser(req)!;
  if (!user.isAdmin && user.providerId !== parsed.data.providerId) {
    res.status(403).json({ ok: false, error: 'You may only subscribe your own provider account.' });
    return;
  }

  try {
    const payment = await createPendingPayment({
      providerId: parsed.data.providerId,
      amount: parsed.data.amount,
      currency: parsed.data.currency,
      actorUid: user.uid,
    });
    res.status(201).json({ ok: true, payment });
  } catch (error) {
    if (sendServiceError(res, error)) return;
    throw error;
  }
}));

// Verified payment-success webhook
app.post('/api/webhook/payment-success', webhookLimiter, asyncHandler(async (req, res) => {
  const rawBody = rawWebhookBody(req);
  if (!rawBody) {
    res.status(400).json({ ok: false, error: 'Raw JSON body required' });
    return;
  }
  if (!verifyHmacSignature(rawBody, req.header('x-webhook-signature'))) {
    logJson('warn', 'webhook_signature_rejected', { route: 'payment-success' });
    res.status(401).json({ ok: false, error: 'Invalid or missing webhook signature' });
    return;
  }

  let jsonBody: unknown;
  try {
    jsonBody = JSON.parse(rawBody.toString('utf8'));
  } catch {
    res.status(400).json({ ok: false, error: 'Malformed JSON payload' });
    return;
  }

  const parsed = webhookPayloadSchema.safeParse(jsonBody);
  if (!parsed.success) {
    res.status(400).json({ ok: false, error: 'Invalid webhook payload', details: parsed.error.issues.map((i) => i.message) });
    return;
  }

  try {
    const result = await processPaymentSuccess(parsed.data);
    if (!result.duplicate) {
      broadcastAdminEvent('payment:verified', {
        eventId: parsed.data.eventId,
        paymentId: parsed.data.paymentId,
        providerId: parsed.data.providerId,
        eventType: 'payment.succeeded',
        timestamp: new Date().toISOString(),
      });
    }
    res.status(200).json({
      ok: true,
      duplicate: result.duplicate,
      processingStatus: result.duplicate ? 'duplicate' : 'processed',
      eventId: parsed.data.eventId,
      paymentId: parsed.data.paymentId,
      providerId: parsed.data.providerId,
      eventType: 'payment.succeeded',
      ...(result.subscriptionExpiresAt ? { subscriptionExpiresAt: result.subscriptionExpiresAt } : {}),
    });
  } catch (error) {
    if (sendServiceError(res, error)) return;
    throw error;
  }
}));

// Verified payment-failure webhook
app.post('/api/webhook/payment-failure', webhookLimiter, asyncHandler(async (req, res) => {
  const rawBody = rawWebhookBody(req);
  if (!rawBody) {
    res.status(400).json({ ok: false, error: 'Raw JSON body required' });
    return;
  }
  if (!verifyHmacSignature(rawBody, req.header('x-webhook-signature'))) {
    logJson('warn', 'webhook_signature_rejected', { route: 'payment-failure' });
    res.status(401).json({ ok: false, error: 'Invalid or missing webhook signature' });
    return;
  }

  let jsonBody: unknown;
  try {
    jsonBody = JSON.parse(rawBody.toString('utf8'));
  } catch {
    res.status(400).json({ ok: false, error: 'Malformed JSON payload' });
    return;
  }

  const parsed = webhookPayloadSchema.safeParse(jsonBody);
  if (!parsed.success) {
    res.status(400).json({ ok: false, error: 'Invalid webhook payload' });
    return;
  }

  try {
    const result = await processPaymentFailure(parsed.data);
    if (!result.duplicate) {
      broadcastAdminEvent('payment:failed', {
        eventId: parsed.data.eventId,
        paymentId: parsed.data.paymentId,
        providerId: parsed.data.providerId,
        eventType: 'payment.failed',
        timestamp: new Date().toISOString(),
      });
    }
    res.status(200).json({
      ok: true,
      duplicate: result.duplicate,
      processingStatus: result.duplicate ? 'duplicate' : 'processed',
      subscriptionActivated: false,
      eventId: parsed.data.eventId,
      paymentId: parsed.data.paymentId,
      providerId: parsed.data.providerId,
      eventType: 'payment.failed',
    });
  } catch (error) {
    if (sendServiceError(res, error)) return;
    throw error;
  }
}));

// Admin operations
app.get('/api/admin/metrics', adminLimiter, requireAdmin, asyncHandler(async (_req, res) => {
  try {
    res.json({ ok: true, metrics: await getAdminMetrics() });
  } catch (error) {
    if (sendServiceError(res, error)) return;
    throw error;
  }
}));

app.post('/api/admin/link-provider', adminLimiter, requireAdmin, asyncHandler(async (req, res) => {
  const parsed = z
    .object({ providerId: z.string().regex(/^[a-zA-Z0-9_-]{1,64}$/), email: z.string().email().max(254) })
    .safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ ok: false, error: 'Invalid link request', details: parsed.error.issues.map((i) => i.message) });
    return;
  }
  const user = getRequestUser(req)!;
  try {
    const result = await linkProviderAccount({ ...parsed.data, actorUid: user.uid });
    res.json({ ok: true, result });
  } catch (error) {
    if (sendServiceError(res, error)) return;
    throw error;
  }
}));

app.post('/api/admin/extend-subscription', adminLimiter, requireAdmin, asyncHandler(async (req, res) => {
  const parsed = z
    .object({ providerId: z.string().regex(/^[a-zA-Z0-9_-]{1,64}$/), days: z.number().int().positive().max(366) })
    .safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ ok: false, error: 'Invalid subscription request' });
    return;
  }
  const user = getRequestUser(req)!;
  try {
    const result = await extendSubscription({ ...parsed.data, actorUid: user.uid });
    res.json({ ok: true, result });
  } catch (error) {
    if (sendServiceError(res, error)) return;
    throw error;
  }
}));

app.post('/api/admin/reconcile', adminLimiter, requireAdmin, asyncHandler(async (_req, res) => {
  const result = await reconcilePendingLeads(50);
  res.json({ ok: true, result });
}));

app.post('/api/admin/process-notifications', adminLimiter, requireAdmin, asyncHandler(async (_req, res) => {
  const result = await processNotificationQueue(25);
  res.json({ ok: true, result });
}));

app.post('/api/admin/expire-subscriptions', adminLimiter, requireAdmin, asyncHandler(async (_req, res) => {
  const expired = await expireSubscriptions();
  res.json({ ok: true, expired });
}));

// Provider summary (quota, subscription)
app.get('/api/provider/summary', adminLimiter, requireUser, asyncHandler(async (req, res) => {
  const user = getRequestUser(req)!;
  try {
    const summary = await getProviderSummary(user.uid);
    if (!summary) {
      res.status(404).json({ ok: false, error: 'No provider profile is linked to this account.' });
      return;
    }
    res.json({ ok: true, summary });
  } catch (error) {
    if (sendServiceError(res, error)) return;
    throw error;
  }
}));

// Provider/admin assignment status updates with replacement logic
app.post('/api/assignments/:assignmentId/status', adminLimiter, requireUser, asyncHandler(async (req, res) => {
  const parsed = assignmentStatusSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ ok: false, error: 'Invalid status update' });
    return;
  }
  const user = getRequestUser(req)!;
  try {
    const result = await updateAssignmentStatusByServer({
      assignmentId: req.params.assignmentId,
      uid: user.uid,
      isAdmin: user.isAdmin,
      status: parsed.data.status,
      rejectionReason: parsed.data.rejectionReason,
    });
    if (result.replacementProviderId) {
      broadcastProviderEvent(result.replacementProviderId, 'assignment:created', {
        leadId: req.params.assignmentId.split('_').slice(0, -1).join('_'),
        providerId: result.replacementProviderId,
        timestamp: new Date().toISOString(),
      });
    }
    res.json({ ok: true, ...result });
  } catch (error) {
    if (sendServiceError(res, error)) return;
    throw error;
  }
}));

// Unknown /api/* routes return JSON 404
app.all('/api/*', (_req, res) => {
  res.status(404).json({ ok: false, error: 'API endpoint not found' });
});

// Centralized error handler
app.use((err: Error, _req: Request, res: Response, _next: NextFunction) => {
  const errType = 'type' in err ? (err as { type?: string }).type : undefined;
  if (errType === 'entity.parse.failed') {
    res.status(400).json({ ok: false, error: 'Malformed JSON payload' });
    return;
  }
  if (errType === 'entity.too.large') {
    res.status(413).json({ ok: false, error: 'Payload too large' });
    return;
  }
  logJson('error', 'unhandled_server_error', { message: err.message });
  res.status(500).json({ ok: false, error: 'Internal server error' });
});

async function start() {
  if (IS_PROD) {
    if (!isAdminConfigured || !adminDb) {
      logJson('error', 'production_preflight_failed', { message: 'Firebase Admin SDK is not configured.' });
      process.exit(1);
    }
    try {
      await adminDb.collection('services').limit(1).get();
    } catch (error) {
      logJson('error', 'production_preflight_failed', {
        message: `Firestore connectivity check failed: ${error instanceof Error ? error.message : String(error)}`,
      });
      process.exit(1);
    }
  }

  if (!IS_PROD) {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(__dirname, 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  const server = app.listen(PORT, '0.0.0.0', () => {
    logJson('info', 'server_started', {
      port: PORT,
      mode: IS_PROD ? 'production' : 'development',
      adminSdkConfigured: isAdminConfigured,
      smtpConfigured: smtpConfigured(),
    });
  });

  const timers: NodeJS.Timeout[] = [];
  if (process.env.DISABLE_BACKGROUND_JOBS !== 'true' && isAdminConfigured) {
    timers.push(
      setInterval(() => {
        void reconcilePendingLeads(25).catch(() => undefined);
      }, 60_000),
      setInterval(() => {
        void processNotificationQueue(10).catch(() => undefined);
      }, 30_000),
      setInterval(() => {
        void expireSubscriptions().catch(() => undefined);
      }, 5 * 60_000)
    );
  }

  const shutdown = () => {
    for (const timer of timers) clearInterval(timer);
    closeAllSseClients();
    server.close(() => process.exit(0));
  };

  process.on('SIGTERM', shutdown);
  process.on('SIGINT', shutdown);
}

// Exported for serverless platforms (Vercel) that invoke the Express app
// directly instead of running a long-lived listener.
export { app };

if (!process.env.VERCEL) {
  start().catch((err) => {
    logJson('error', 'server_boot_failed', {
      message: err instanceof Error ? err.message : String(err),
      stack: err instanceof Error ? err.stack?.slice(0, 2000) : undefined,
    });
    process.exit(1);
  });
}
