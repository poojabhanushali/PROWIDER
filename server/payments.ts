import crypto from 'node:crypto';
import { FieldValue, Timestamp } from 'firebase-admin/firestore';
import { adminDb } from './firebaseAdmin.ts';
import { currentPeriod } from './allocation.ts';

export class PaymentError extends Error {
  status: number;
  code: string;
  constructor(status: number, code: string, message: string) {
    super(message);
    this.status = status;
    this.code = code;
  }
}

export interface PaymentWebhookPayload {
  eventId: string;
  paymentId: string;
  providerId: string;
  amount?: number;
  currency?: string;
  reason?: string;
}

const SUBSCRIPTION_DAYS = Number(process.env.SUBSCRIPTION_DAYS || 30);

function subscriptionExtensionMs(): number {
  return Math.max(1, SUBSCRIPTION_DAYS) * 24 * 60 * 60 * 1000;
}

export async function createPendingPayment(input: {
  providerId: string;
  amount: number;
  currency: string;
  actorUid: string;
}): Promise<Record<string, unknown>> {
  if (!adminDb) throw new PaymentError(503, 'not_configured', 'Payment service is not configured.');
  const paymentId = `pay_${crypto.randomBytes(8).toString('hex')}`;
  const externalReference = `sub_${input.providerId}_${Date.now()}`;
  const payload = {
    id: paymentId,
    providerId: input.providerId,
    amount: input.amount,
    currency: input.currency,
    status: 'pending',
    externalReference,
    createdAt: FieldValue.serverTimestamp(),
    updatedAt: FieldValue.serverTimestamp(),
  };
  await adminDb.collection('payments').doc(paymentId).set(payload);
  const logId = `log_pay_${Date.now()}_${crypto.randomBytes(3).toString('hex')}`;
  await adminDb.collection('auditLogs').doc(logId).set({
    id: logId,
    actorUid: input.actorUid,
    action: 'PAYMENT_INTENT_CREATED',
    entityType: 'payment',
    entityId: paymentId,
    summary: `Created pending payment for ${input.providerId} (${input.currency} ${input.amount}).`,
    createdAt: FieldValue.serverTimestamp(),
  });
  return { ...payload, createdAt: new Date().toISOString(), updatedAt: new Date().toISOString() };
}

export async function processPaymentSuccess(payload: PaymentWebhookPayload): Promise<{
  duplicate: boolean;
  providerId?: string;
  subscriptionExpiresAt?: string;
}> {
  if (!adminDb) throw new PaymentError(503, 'not_configured', 'Payment service is not configured.');

  return adminDb.runTransaction(async (tx) => {
    const eventRef = adminDb!.collection('webhookEvents').doc(payload.eventId);
    const existingEvent = await tx.get(eventRef);
    if (existingEvent.exists) {
      return { duplicate: true };
    }

    const paymentRef = adminDb!.collection('payments').doc(payload.paymentId);
    const paymentSnap = await tx.get(paymentRef);
    if (!paymentSnap.exists) {
      throw new PaymentError(404, 'unknown_payment', 'Payment record not found.');
    }
    const payment = paymentSnap.data()!;
    if (payment.providerId !== payload.providerId) {
      throw new PaymentError(400, 'provider_mismatch', 'Payment provider does not match payload.');
    }
    if (payload.amount !== undefined && Number(payment.amount) !== payload.amount) {
      throw new PaymentError(400, 'amount_mismatch', 'Payment amount does not match payload.');
    }
    if (payload.currency && String(payment.currency).toUpperCase() !== payload.currency.toUpperCase()) {
      throw new PaymentError(400, 'currency_mismatch', 'Payment currency does not match payload.');
    }

    const providerRef = adminDb!.collection('providers').doc(payload.providerId);
    const providerSnap = await tx.get(providerRef);
    if (!providerSnap.exists) {
      throw new PaymentError(404, 'unknown_provider', 'Provider record not found.');
    }
    const provider = providerSnap.data()!;

    const now = Date.now();
    const existingExpiry = provider.subscriptionExpiresAt?.toMillis?.() ?? 0;
    const base = Math.max(now, Number(existingExpiry) || 0);
    const expiresAtMs = base + subscriptionExtensionMs();
    const expiresAt = Timestamp.fromMillis(expiresAtMs);

    if (payment.status === 'succeeded') {
      tx.set(eventRef, {
        eventId: payload.eventId,
        paymentId: payload.paymentId,
        providerId: payload.providerId,
        eventType: 'payment.succeeded',
        signatureValid: true,
        processingStatus: 'duplicate',
        processedAt: FieldValue.serverTimestamp(),
      });
      return { duplicate: true };
    }

    const period = currentPeriod();
    const quotaRef = adminDb!.collection('monthlyQuotas').doc(`${payload.providerId}_${period}`);
    const quotaSnap = await tx.get(quotaRef);

    tx.update(paymentRef, {
      status: 'succeeded',
      updatedAt: FieldValue.serverTimestamp(),
    });

    tx.update(providerRef, {
      subscriptionStatus: 'active',
      subscriptionExpiresAt: expiresAt,
      updatedAt: FieldValue.serverTimestamp(),
    });

    tx.set(quotaRef, {
      id: `${payload.providerId}_${period}`,
      providerId: payload.providerId,
      period,
      quotaLimit: Number(provider.monthlyQuota ?? 10),
      leadsReceived: 0,
      updatedAt: FieldValue.serverTimestamp(),
    });

    tx.set(eventRef, {
      eventId: payload.eventId,
      paymentId: payload.paymentId,
      providerId: payload.providerId,
      eventType: 'payment.succeeded',
      signatureValid: true,
      processingStatus: 'processed',
      processedAt: FieldValue.serverTimestamp(),
    });

    const logId = `log_wh_${Date.now()}_${crypto.randomBytes(3).toString('hex')}`;
    tx.set(adminDb!.collection('auditLogs').doc(logId), {
      id: logId,
      actorUid: 'payment_webhook',
      action: 'SUBSCRIPTION_ACTIVATED',
      entityType: 'provider',
      entityId: payload.providerId,
      summary: `Payment ${payload.paymentId} verified. Subscription active until ${expiresAt.toDate().toISOString()}; quota ${quotaSnap.exists ? 'reset' : 'initialized'}.`,
      createdAt: FieldValue.serverTimestamp(),
    });

    return {
      duplicate: false,
      providerId: payload.providerId,
      subscriptionExpiresAt: expiresAt.toDate().toISOString(),
    };
  });
}

export async function processPaymentFailure(payload: PaymentWebhookPayload): Promise<{
  duplicate: boolean;
  providerId?: string;
}> {
  if (!adminDb) throw new PaymentError(503, 'not_configured', 'Payment service is not configured.');

  return adminDb.runTransaction(async (tx) => {
    const eventRef = adminDb!.collection('webhookEvents').doc(payload.eventId);
    const existingEvent = await tx.get(eventRef);
    if (existingEvent.exists) {
      return { duplicate: true };
    }

    const paymentRef = adminDb!.collection('payments').doc(payload.paymentId);
    const paymentSnap = await tx.get(paymentRef);
    if (!paymentSnap.exists) {
      throw new PaymentError(404, 'unknown_payment', 'Payment record not found.');
    }
    const payment = paymentSnap.data()!;
    if (payment.providerId !== payload.providerId) {
      throw new PaymentError(400, 'provider_mismatch', 'Payment provider does not match payload.');
    }

    tx.update(paymentRef, {
      status: 'failed',
      updatedAt: FieldValue.serverTimestamp(),
    });

    tx.set(eventRef, {
      eventId: payload.eventId,
      paymentId: payload.paymentId,
      providerId: payload.providerId,
      eventType: 'payment.failed',
      signatureValid: true,
      processingStatus: 'processed',
      processedAt: FieldValue.serverTimestamp(),
    });

    return { duplicate: false, providerId: payload.providerId };
  });
}
