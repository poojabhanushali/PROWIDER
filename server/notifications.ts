import { FieldValue } from 'firebase-admin/firestore';
import nodemailer, { type Transporter } from 'nodemailer';
import { adminDb } from './firebaseAdmin.ts';

const MAX_ATTEMPTS = Number(process.env.NOTIFICATION_MAX_ATTEMPTS || 3);
const MAIL_FROM = process.env.SMTP_FROM || 'PROWIDER <no-reply@prowider.example>';

let transporter: Transporter | null = null;

export function smtpConfigured(): boolean {
  return Boolean(process.env.SMTP_HOST);
}

function getTransporter(): Transporter | null {
  if (!smtpConfigured()) return null;
  if (!transporter) {
    transporter = nodemailer.createTransport({
      host: process.env.SMTP_HOST,
      port: Number(process.env.SMTP_PORT || 587),
      secure: process.env.SMTP_SECURE === 'true',
      ...(process.env.SMTP_USER
        ? { auth: { user: process.env.SMTP_USER, pass: process.env.SMTP_PASS } }
        : {}),
    });
  }
  return transporter;
}

export interface NotificationSweepResult {
  scanned: number;
  sent: number;
  failed: number;
  skipped: number;
}

export async function processNotificationQueue(max = 10): Promise<NotificationSweepResult> {
  if (!adminDb) return { scanned: 0, sent: 0, failed: 0, skipped: 0 };

  const snapshot = await adminDb
    .collection('notifications')
    .where('status', 'in', ['pending', 'failed'])
    .limit(max)
    .get();

  let sent = 0;
  let failed = 0;
  let skipped = 0;

  for (const notificationDoc of snapshot.docs) {
    const notification = notificationDoc.data();
    const attempts = Number(notification.attempts ?? 0);

    if (notification.status === 'failed' && attempts >= MAX_ATTEMPTS) {
      skipped += 1;
      continue;
    }

    if (notification.status === 'failed') {
      const updatedMs = notification.updatedAt?.toMillis?.() ?? 0;
      const backoffMs = Math.min(15 * 60 * 1000, 30_000 * 2 ** Math.max(0, attempts - 1));
      if (Date.now() - updatedMs < backoffMs) {
        skipped += 1;
        continue;
      }
    }

    const assignmentSnap = await adminDb
      .collection('assignments')
      .doc(String(notification.assignmentId))
      .get();
    const providerSnap = await adminDb.collection('providers').doc(String(notification.providerId)).get();
    const providerEmail = providerSnap.data()?.email;

    if (!assignmentSnap.exists) {
      await notificationDoc.ref.update({
        status: 'failed',
        attempts: attempts + 1,
        lastError: 'Assignment no longer exists',
        updatedAt: FieldValue.serverTimestamp(),
      });
      failed += 1;
      continue;
    }

    if (!providerEmail) {
      await notificationDoc.ref.update({
        status: 'failed',
        attempts: attempts + 1,
        lastError: 'Provider email missing',
        updatedAt: FieldValue.serverTimestamp(),
      });
      failed += 1;
      continue;
    }

    const mailer = getTransporter();
    if (!mailer) {
      await notificationDoc.ref.update({
        status: 'failed',
        attempts: attempts + 1,
        lastError: 'SMTP not configured',
        updatedAt: FieldValue.serverTimestamp(),
      });
      failed += 1;
      continue;
    }

    const assignment = assignmentSnap.data()!;
    try {
      await mailer.sendMail({
        from: MAIL_FROM,
        to: providerEmail,
        subject: `New ${assignment.serviceId} lead in ${assignment.city}`,
        text: [
          `A new lead has been assigned to your provider account.`,
          ``,
          `Customer: ${assignment.customerName}`,
          `City: ${assignment.city}`,
          `Service: ${assignment.serviceId}`,
          `Role: ${assignment.roleType}`,
          ``,
          `Sign in to the PROWIDER provider portal to review the full details and respond.`,
        ].join('\n'),
      });

      await notificationDoc.ref.update({
        status: 'sent',
        attempts: attempts + 1,
        lastError: '',
        updatedAt: FieldValue.serverTimestamp(),
      });
      await assignmentSnap.ref.update({
        notificationStatus: 'sent',
        updatedAt: FieldValue.serverTimestamp(),
      });
      sent += 1;
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      await notificationDoc.ref.update({
        status: 'failed',
        attempts: attempts + 1,
        lastError: message.slice(0, 300),
        updatedAt: FieldValue.serverTimestamp(),
      });
      await assignmentSnap.ref.update({
        notificationStatus: 'failed',
        updatedAt: FieldValue.serverTimestamp(),
      });
      failed += 1;
    }
  }

  return { scanned: snapshot.size, sent, failed, skipped };
}
