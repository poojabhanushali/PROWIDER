import { FieldValue, Timestamp } from 'firebase-admin/firestore';
import { providerIneligibilityReason, type AllocationProvider } from '../src/domain/allocationDecision.ts';
import { adminAuth, adminDb } from './firebaseAdmin.ts';
import { currentPeriod } from './allocation.ts';
import { PaymentError } from './payments.ts';

function toMillis(value: unknown): number | null {
  if (!value) return null;
  if (typeof value === 'number') return value;
  if (value instanceof Date) return value.getTime();
  if (value instanceof Timestamp) return value.toMillis();
  if (typeof value === 'object' && 'toMillis' in value && typeof (value as { toMillis: () => number }).toMillis === 'function') {
    return (value as { toMillis: () => number }).toMillis();
  }
  if (typeof value === 'object' && 'seconds' in value) {
    return Number((value as { seconds: number }).seconds) * 1000;
  }
  return null;
}

export async function linkProviderAccount(input: {
  providerId: string;
  email: string;
  actorUid: string;
}): Promise<{ providerId: string; ownerUid: string; email: string }> {
  if (!adminDb || !adminAuth) throw new PaymentError(503, 'not_configured', 'Admin service is not configured.');
  const providerRef = adminDb.collection('providers').doc(input.providerId);
  const providerSnap = await providerRef.get();
  if (!providerSnap.exists) throw new PaymentError(404, 'unknown_provider', 'Provider not found.');

  let targetUser;
  try {
    targetUser = await adminAuth.getUserByEmail(input.email.trim().toLowerCase());
  } catch {
    throw new PaymentError(404, 'unknown_user', 'No signed-in account exists for that email yet.');
  }
  if (!targetUser.emailVerified) {
    throw new PaymentError(400, 'unverified_email', 'The provider account email is not verified.');
  }

  const previousOwnerUid = providerSnap.data()?.ownerUid;
  const batch = adminDb.batch();
  batch.update(providerRef, {
    ownerUid: targetUser.uid,
    updatedAt: FieldValue.serverTimestamp(),
  });

  const userRef = adminDb.collection('users').doc(targetUser.uid);
  const userSnap = await userRef.get();
  if (userSnap.exists) {
    batch.update(userRef, {
      role: 'provider',
      linkedProviderId: input.providerId,
      updatedAt: FieldValue.serverTimestamp(),
    });
  } else {
    batch.set(userRef, {
      uid: targetUser.uid,
      email: targetUser.email,
      displayName: targetUser.displayName || input.email,
      role: 'provider',
      linkedProviderId: input.providerId,
      createdAt: FieldValue.serverTimestamp(),
      updatedAt: FieldValue.serverTimestamp(),
    });
  }

  if (previousOwnerUid && previousOwnerUid !== targetUser.uid) {
    const previousRef = adminDb.collection('users').doc(previousOwnerUid);
    const previousSnap = await previousRef.get();
    if (previousSnap.exists) {
      batch.update(previousRef, {
        linkedProviderId: FieldValue.delete(),
        updatedAt: FieldValue.serverTimestamp(),
      });
    }
  }

  const logId = `log_link_${Date.now()}`;
  batch.set(adminDb.collection('auditLogs').doc(logId), {
    id: logId,
    actorUid: input.actorUid,
    action: 'PROVIDER_LINKED',
    entityType: 'provider',
    entityId: input.providerId,
    summary: `Linked provider ${input.providerId} to account ${input.email}.`,
    createdAt: FieldValue.serverTimestamp(),
  });

  await batch.commit();
  return { providerId: input.providerId, ownerUid: targetUser.uid, email: targetUser.email ?? input.email };
}

export async function extendSubscription(input: {
  providerId: string;
  days: number;
  actorUid: string;
}): Promise<{ providerId: string; subscriptionExpiresAt: string }> {
  if (!adminDb) throw new PaymentError(503, 'not_configured', 'Admin service is not configured.');
  const providerRef = adminDb.collection('providers').doc(input.providerId);
  const providerSnap = await providerRef.get();
  if (!providerSnap.exists) throw new PaymentError(404, 'unknown_provider', 'Provider not found.');
  const provider = providerSnap.data()!;
  const now = Date.now();
  const base = Math.max(now, Number(toMillis(provider.subscriptionExpiresAt) ?? 0));
  const expiry = Timestamp.fromMillis(base + Math.max(1, input.days) * 24 * 60 * 60 * 1000);
  await providerRef.update({
    subscriptionStatus: 'active',
    subscriptionExpiresAt: expiry,
    updatedAt: FieldValue.serverTimestamp(),
  });
  const logId = `log_extend_${Date.now()}`;
  await adminDb.collection('auditLogs').doc(logId).set({
    id: logId,
    actorUid: input.actorUid,
    action: 'SUBSCRIPTION_EXTENDED',
    entityType: 'provider',
    entityId: input.providerId,
    summary: `Extended ${input.providerId} subscription by ${input.days} days to ${expiry.toDate().toISOString()}.`,
    createdAt: FieldValue.serverTimestamp(),
  });
  return { providerId: input.providerId, subscriptionExpiresAt: expiry.toDate().toISOString() };
}

export async function getAdminMetrics(): Promise<Record<string, unknown>> {
  if (!adminDb) throw new PaymentError(503, 'not_configured', 'Admin service is not configured.');
  const leads = adminDb.collection('leads');
  const providers = adminDb.collection('providers');
  const [totalLeads, allocatedLeads, pendingLeads, totalProviders, activeProviders, totalAssignments, notifications] =
    await Promise.all([
      leads.count().get(),
      leads.where('allocationStatus', '==', 'allocated').count().get(),
      leads.where('allocationStatus', '==', 'pending_allocation').count().get(),
      providers.count().get(),
      providers.where('isActive', '==', true).count().get(),
      adminDb.collection('assignments').count().get(),
      adminDb.collection('notifications').where('status', '==', 'pending').count().get(),
    ]);

  const succeeded = await adminDb
    .collection('payments')
    .where('status', '==', 'succeeded')
    .limit(500)
    .get();
  const revenue = succeeded.docs.reduce((sum, docSnap) => sum + Number(docSnap.data().amount ?? 0), 0);
  const pendingPayments = await adminDb.collection('payments').where('status', '==', 'pending').count().get();

  return {
    totalLeads: totalLeads.data().count,
    allocatedLeads: allocatedLeads.data().count,
    pendingLeads: pendingLeads.data().count,
    totalProviders: totalProviders.data().count,
    activeProviders: activeProviders.data().count,
    totalAssignments: totalAssignments.data().count,
    pendingNotifications: notifications.data().count,
    successfulPayments: succeeded.size,
    pendingPayments: pendingPayments.data().count,
    revenue,
  };
}

export async function getProviderSummary(uid: string): Promise<Record<string, unknown> | null> {
  if (!adminDb) throw new PaymentError(503, 'not_configured', 'Admin service is not configured.');
  const providerSnap = await adminDb.collection('providers').where('ownerUid', '==', uid).limit(1).get();
  if (providerSnap.empty) return null;
  const providerDoc = providerSnap.docs[0];
  const provider = providerDoc.data();
  const period = currentPeriod();
  const quotaSnap = await adminDb.collection('monthlyQuotas').doc(`${providerDoc.id}_${period}`).get();
  const assignments = await adminDb.collection('assignments').where('providerId', '==', providerDoc.id).count().get();
  return {
    providerId: providerDoc.id,
    businessName: provider.businessName,
    email: provider.email,
    subscriptionStatus: provider.subscriptionStatus,
    subscriptionExpiresAt: provider.subscriptionExpiresAt?.toDate?.()?.toISOString?.() ?? null,
    monthlyQuota: provider.monthlyQuota,
    period,
    leadsReceived: quotaSnap.exists ? quotaSnap.data()!.leadsReceived : 0,
    remainingQuota: Math.max(0, Number(provider.monthlyQuota ?? 0) - Number(quotaSnap.data()?.leadsReceived ?? 0)),
    totalAssignments: assignments.data().count,
  };
}

export async function updateAssignmentStatusByServer(input: {
  assignmentId: string;
  uid: string;
  isAdmin: boolean;
  status: 'accepted' | 'rejected' | 'completed';
  rejectionReason?: string;
}): Promise<{ status: string; replacementProviderId?: string; reason?: string }> {
  if (!adminDb) throw new PaymentError(503, 'not_configured', 'Admin service is not configured.');

  return adminDb.runTransaction(async (tx) => {
    const assignmentRef = adminDb!.collection('assignments').doc(input.assignmentId);
    const assignmentSnap = await tx.get(assignmentRef);
    if (!assignmentSnap.exists) throw new PaymentError(404, 'unknown_assignment', 'Assignment not found.');
    const assignment = assignmentSnap.data()!;

    if (!input.isAdmin && assignment.providerOwnerUid !== input.uid) {
      throw new PaymentError(403, 'forbidden', 'This assignment does not belong to your provider account.');
    }
    if (assignment.assignmentStatus === 'completed' || assignment.assignmentStatus === 'replaced') {
      throw new PaymentError(409, 'terminal_assignment', 'Assignment is already final.');
    }

    const leadRef = adminDb!.collection('leads').doc(String(assignment.leadId));
    const leadSnap = await tx.get(leadRef);
    if (!leadSnap.exists) throw new PaymentError(404, 'unknown_lead', 'Lead not found.');
    const lead = leadSnap.data()!;

    if (input.status === 'accepted' || input.status === 'completed') {
      tx.update(assignmentRef, {
        assignmentStatus: input.status,
        updatedAt: FieldValue.serverTimestamp(),
      });
      if (input.status === 'completed') {
        tx.update(leadRef, {
          status: 'completed',
          updatedAt: FieldValue.serverTimestamp(),
        });
      } else {
        tx.update(leadRef, {
          status: 'partially_accepted',
          updatedAt: FieldValue.serverTimestamp(),
        });
      }
      return { status: input.status };
    }

    const serviceRef = adminDb!.collection('services').doc(String(lead.serviceId));
    const rotationRef = adminDb!.collection('rotationState').doc(String(lead.serviceId));
    const serviceSnap = await tx.get(serviceRef);
    const rotationSnap = await tx.get(rotationRef);
    const rotationIndex = rotationSnap.exists ? Number(rotationSnap.data()!.rotationIndex ?? 0) : 0;

    const leadAssignmentsSnap = await tx.get(
      adminDb!.collection('assignments').where('leadId', '==', String(assignment.leadId))
    );
    const usedProviderIds = new Set(leadAssignmentsSnap.docs.map((docSnap) => String(docSnap.data().providerId)));
    usedProviderIds.add(String(assignment.providerId));

    const service = serviceSnap.exists ? serviceSnap.data()! : null;
    const mandatoryIds: string[] = service && Array.isArray(service.mandatoryIds) ? service.mandatoryIds : [];
    const optionalPoolIds: string[] = service && Array.isArray(service.optionalPoolIds) ? service.optionalPoolIds : [];
    const mandatorySet = new Set(mandatoryIds);

    const period = currentPeriod();
    const nowMs = Date.now();
    const candidates: AllocationProvider[] = [];
    if (service) {
      for (const providerId of optionalPoolIds) {
        if (mandatorySet.has(providerId) || usedProviderIds.has(providerId)) continue;
        const providerSnap = await tx.get(adminDb!.collection('providers').doc(providerId));
        const quotaSnap = await tx.get(adminDb!.collection('monthlyQuotas').doc(`${providerId}_${period}`));
        if (!providerSnap.exists) continue;
        const provider = providerSnap.data()!;
        candidates.push({
          id: providerId,
          verificationStatus: String(provider.verificationStatus ?? ''),
          isActive: Boolean(provider.isActive),
          subscriptionStatus: String(provider.subscriptionStatus ?? ''),
          subscriptionExpiresAtMs: toMillis(provider.subscriptionExpiresAt),
          serviceIds: Array.isArray(provider.serviceIds) ? provider.serviceIds : [],
          cities: Array.isArray(provider.cities) ? provider.cities : [],
          monthlyQuota: Number(provider.monthlyQuota ?? 0),
          used: quotaSnap.exists ? Number(quotaSnap.data()!.leadsReceived ?? 0) : 0,
        });
      }
    }

    const eligible = candidates.filter(
      (provider) =>
        providerIneligibilityReason(provider, String(lead.serviceId), String(lead.city), nowMs) === null
    );
    const startIndex =
      eligible.length > 0
        ? ((Math.trunc(rotationIndex) % eligible.length) + eligible.length) % eligible.length
        : 0;
    const replacement = eligible.length > 0 ? eligible[startIndex] : null;

    let replacementAssignmentId = '';
    let replacementAssignmentExists = true;
    let replacementOwnerUid: string | undefined;
    let replacementNotificationExists = true;
    if (replacement) {
      replacementAssignmentId = `${assignment.leadId}_${replacement.id}`;
      const replacementRef = adminDb!.collection('assignments').doc(replacementAssignmentId);
      const replacementSnap = await tx.get(replacementRef);
      replacementAssignmentExists = replacementSnap.exists;
      const providerSnap = await tx.get(adminDb!.collection('providers').doc(replacement.id));
      replacementOwnerUid = providerSnap.data()?.ownerUid;
      const notifSnap = await tx.get(
        adminDb!.collection('notifications').doc(`notif_${replacementAssignmentId}`)
      );
      replacementNotificationExists = notifSnap.exists;
    }

    // All reads are complete; perform writes.
    tx.update(assignmentRef, {
      assignmentStatus: 'rejected',
      rejectionReason: (input.rejectionReason ?? 'Rejected by provider').slice(0, 300),
      updatedAt: FieldValue.serverTimestamp(),
    });

    if (assignment.roleType === 'mandatory') {
      tx.update(leadRef, {
        status: 'partially_accepted',
        allocationReason: 'Mandatory provider rejected the lead; manual review required.',
        updatedAt: FieldValue.serverTimestamp(),
      });
      return { status: 'rejected', reason: 'Mandatory rejection requires manual review.' };
    }

    if (!service) {
      tx.update(leadRef, { status: 'partially_accepted', updatedAt: FieldValue.serverTimestamp() });
      return { status: 'rejected', reason: 'Service configuration missing.' };
    }

    if (!replacement) {
      tx.update(leadRef, {
        status: 'partially_accepted',
        allocationReason: 'No eligible replacement provider available after rejection.',
        updatedAt: FieldValue.serverTimestamp(),
      });
      return { status: 'rejected', reason: 'No eligible replacement provider.' };
    }

    if (!replacementAssignmentExists) {
      const payload: Record<string, unknown> = {
        id: replacementAssignmentId,
        leadId: assignment.leadId,
        providerId: replacement.id,
        customerName: assignment.customerName,
        normalizedMobile: assignment.normalizedMobile,
        city: assignment.city,
        serviceId: assignment.serviceId,
        description: assignment.description,
        roleType: 'replacement',
        assignmentStatus: 'assigned',
        notificationStatus: 'pending',
        createdAt: FieldValue.serverTimestamp(),
        updatedAt: FieldValue.serverTimestamp(),
      };
      if (typeof replacementOwnerUid === 'string' && replacementOwnerUid) {
        payload.providerOwnerUid = replacementOwnerUid;
      }
      tx.set(adminDb!.collection('assignments').doc(replacementAssignmentId), payload);

      tx.set(adminDb!.collection('monthlyQuotas').doc(`${replacement.id}_${period}`), {
        id: `${replacement.id}_${period}`,
        providerId: replacement.id,
        period,
        quotaLimit: replacement.monthlyQuota,
        leadsReceived: replacement.used + 1,
        updatedAt: FieldValue.serverTimestamp(),
      });

      if (!replacementNotificationExists) {
        tx.set(adminDb!.collection('notifications').doc(`notif_${replacementAssignmentId}`), {
          id: `notif_${replacementAssignmentId}`,
          assignmentId: replacementAssignmentId,
          providerId: replacement.id,
          type: 'lead_assigned',
          status: 'pending',
          attempts: 0,
          createdAt: FieldValue.serverTimestamp(),
          updatedAt: FieldValue.serverTimestamp(),
        });
      }
    }

    const currentAssigned: string[] = Array.isArray(lead.assignedProviderIds) ? lead.assignedProviderIds : [];
    const nextAssigned = currentAssigned.map((id: string) => (id === assignment.providerId ? replacement.id : id));
    if (!nextAssigned.includes(replacement.id)) nextAssigned.push(replacement.id);

    tx.update(leadRef, {
      assignedProviderIds: nextAssigned,
      allocationReason: FieldValue.delete(),
      updatedAt: FieldValue.serverTimestamp(),
    });
    tx.set(rotationRef, {
      serviceId: lead.serviceId,
      rotationIndex: (startIndex + 1) % eligible.length,
      lastAssignedProviderIds: nextAssigned,
      updatedAt: FieldValue.serverTimestamp(),
    });

    const logId = `log_replace_${Date.now()}`;
    tx.set(adminDb!.collection('auditLogs').doc(logId), {
      id: logId,
      actorUid: input.uid,
      action: 'ASSIGNMENT_REPLACED',
      entityType: 'assignment',
      entityId: input.assignmentId,
      summary: `Replaced ${assignment.providerId} with ${replacement.id} for lead ${assignment.leadId}.`,
      createdAt: FieldValue.serverTimestamp(),
    });

    return { status: 'rejected', replacementProviderId: replacement.id };
  });
}
