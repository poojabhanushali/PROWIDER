import { FieldValue, Timestamp, type Transaction } from 'firebase-admin/firestore';
import {
  decideAllocation,
  type AllocationProvider,
} from '../src/domain/allocationDecision.ts';
import { adminDb } from './firebaseAdmin.ts';

export interface AllocationResult {
  status: 'allocated' | 'pending_allocation' | 'already_allocated' | 'missing';
  assignedProviderIds: string[];
  reason?: string;
}

export function currentPeriod(now = new Date()): string {
  return `${now.getUTCFullYear()}-${String(now.getUTCMonth() + 1).padStart(2, '0')}`;
}

function toMillis(value: unknown): number | null {
  if (!value) return null;
  if (typeof value === 'number') return value;
  if (value instanceof Date) return value.getTime();
  if (value instanceof Timestamp) return value.toMillis();
  if (typeof value === 'object' && 'toMillis' in value && typeof (value as { toMillis: () => number }).toMillis === 'function') {
    return (value as { toMillis: () => number }).toMillis();
  }
  if (typeof value === 'object' && 'seconds' in value) {
    const seconds = Number((value as { seconds: number }).seconds);
    return Number.isFinite(seconds) ? seconds * 1000 : null;
  }
  return null;
}

async function runAllocationTransaction<T>(fn: (tx: Transaction) => Promise<T>): Promise<T> {
  if (!adminDb) throw new Error('Allocation service is not configured.');
  let lastError: unknown;
  for (let attempt = 0; attempt < 8; attempt += 1) {
    try {
      return await adminDb.runTransaction(fn);
    } catch (error) {
      lastError = error;
      const delay = 40 * 2 ** attempt + Math.random() * 120;
      await new Promise((resolve) => setTimeout(resolve, delay));
    }
  }
  throw lastError;
}

const serviceChains = new Map<string, Promise<unknown>>();

async function withServiceLock<T>(serviceId: string, task: () => Promise<T>): Promise<T> {
  const previous = serviceChains.get(serviceId) ?? Promise.resolve();
  const run = previous.then(task, task);
  serviceChains.set(
    serviceId,
    run.then(
      () => undefined,
      () => undefined
    )
  );
  return run;
}

export async function allocateLeadById(leadId: string): Promise<AllocationResult> {
  if (!adminDb) throw new Error('Allocation service is not configured.');
  const match = /^[0-9]{10}_(.+)$/.exec(leadId);
  return withServiceLock(match ? match[1] : leadId, () => allocateLeadByIdUnlocked(leadId));
}

async function allocateLeadByIdUnlocked(leadId: string): Promise<AllocationResult> {
  if (!adminDb) throw new Error('Allocation service is not configured.');
  const period = currentPeriod();
  const nowMs = Date.now();

  return runAllocationTransaction(async (tx) => {
    const leadRef = adminDb!.collection('leads').doc(leadId);
    const leadSnap = await tx.get(leadRef);
    if (!leadSnap.exists) {
      return { status: 'missing' as const, assignedProviderIds: [] };
    }

    const lead = leadSnap.data()!;
    if (lead.allocationStatus === 'allocated') {
      return {
        status: 'already_allocated' as const,
        assignedProviderIds: Array.isArray(lead.assignedProviderIds) ? lead.assignedProviderIds : [],
      };
    }

    const serviceRef = adminDb!.collection('services').doc(String(lead.serviceId));
    const rotationRef = adminDb!.collection('rotationState').doc(String(lead.serviceId));
    const serviceSnap = await tx.get(serviceRef);
    const rotationSnap = await tx.get(rotationRef);

    if (!serviceSnap.exists) {
      const reason = 'Requested service is not configured.';
      tx.update(leadRef, {
        allocationStatus: 'pending_allocation',
        allocationReason: reason,
        updatedAt: FieldValue.serverTimestamp(),
      });
      return { status: 'pending_allocation' as const, assignedProviderIds: [], reason };
    }

    const service = serviceSnap.data()!;
    const rotationIndex = rotationSnap.exists ? Number(rotationSnap.data()!.rotationIndex ?? 0) : 0;

    const mandatoryIds: string[] = Array.isArray(service.mandatoryIds) ? service.mandatoryIds : [];
    const optionalPoolIds: string[] = Array.isArray(service.optionalPoolIds) ? service.optionalPoolIds : [];
    const candidateIds = Array.from(new Set([...mandatoryIds, ...optionalPoolIds]));

    const candidates: AllocationProvider[] = [];
    for (const providerId of candidateIds) {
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

    const decision = decideAllocation({
      service: {
        id: String(lead.serviceId),
        mandatoryIds,
        optionalPoolIds,
        optionalPickCount: Number(service.optionalPickCount ?? 0),
        isActive: Boolean(service.isActive),
      },
      candidates,
      city: String(lead.city ?? ''),
      rotationIndex,
      nowMs,
    });

    if (decision.status === 'pending_allocation') {
      tx.update(leadRef, {
        allocationStatus: 'pending_allocation',
        allocationReason: (decision.reason ?? 'No eligible providers.').slice(0, 500),
        updatedAt: FieldValue.serverTimestamp(),
      });
      return {
        status: 'pending_allocation' as const,
        assignedProviderIds: [],
        reason: decision.reason,
      };
    }

    const assignedIds = Array.from(new Set(decision.assignedIds));
    if (assignedIds.length !== decision.assignedIds.length) {
      throw new Error('Allocation produced duplicate provider IDs.');
    }

    const mandatorySet = new Set(mandatoryIds);
    const providerMap = new Map(candidates.map((provider) => [provider.id, provider]));

    // All reads must happen before the first write in a Firestore transaction.
    const ownerUidMap = new Map<string, string | undefined>();
    const notificationExists = new Map<string, boolean>();
    for (const providerId of assignedIds) {
      const providerDoc = await tx.get(adminDb!.collection('providers').doc(providerId));
      ownerUidMap.set(providerId, providerDoc.data()?.ownerUid);
      const notificationSnap = await tx.get(
        adminDb!.collection('notifications').doc(`notif_${leadId}_${providerId}`)
      );
      notificationExists.set(providerId, notificationSnap.exists);
    }

    tx.update(leadRef, {
      status: 'allocated',
      allocationStatus: 'allocated',
      assignedProviderIds: assignedIds,
      allocationReason: FieldValue.delete(),
      updatedAt: FieldValue.serverTimestamp(),
    });

    for (const providerId of assignedIds) {
      const provider = providerMap.get(providerId)!;
      const assignmentId = `${leadId}_${providerId}`;
      const assignmentRef = adminDb!.collection('assignments').doc(assignmentId);
      const notificationRef = adminDb!.collection('notifications').doc(`notif_${assignmentId}`);

      const assignmentPayload: Record<string, unknown> = {
        id: assignmentId,
        leadId,
        providerId,
        customerName: lead.customerName,
        normalizedMobile: lead.normalizedMobile,
        city: lead.city,
        serviceId: lead.serviceId,
        description: lead.description,
        roleType: mandatorySet.has(providerId) ? 'mandatory' : 'optional',
        assignmentStatus: 'assigned',
        notificationStatus: 'pending',
        createdAt: FieldValue.serverTimestamp(),
        updatedAt: FieldValue.serverTimestamp(),
      };

      const ownerUid = ownerUidMap.get(providerId);
      if (typeof ownerUid === 'string' && ownerUid) assignmentPayload.providerOwnerUid = ownerUid;

      tx.set(assignmentRef, assignmentPayload);

      tx.set(adminDb!.collection('monthlyQuotas').doc(`${providerId}_${period}`), {
        id: `${providerId}_${period}`,
        providerId,
        period,
        quotaLimit: provider.monthlyQuota,
        leadsReceived: provider.used + 1,
        updatedAt: FieldValue.serverTimestamp(),
      });

      if (!notificationExists.get(providerId)) {
        tx.set(notificationRef, {
          id: `notif_${assignmentId}`,
          assignmentId,
          providerId,
          type: 'lead_assigned',
          status: 'pending',
          attempts: 0,
          createdAt: FieldValue.serverTimestamp(),
          updatedAt: FieldValue.serverTimestamp(),
        });
      }
    }

    tx.set(rotationRef, {
      serviceId: lead.serviceId,
      rotationIndex: decision.nextRotationIndex,
      lastAssignedProviderIds: assignedIds,
      updatedAt: FieldValue.serverTimestamp(),
    });

    const logId = `log_alloc_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
    tx.set(adminDb!.collection('auditLogs').doc(logId), {
      id: logId,
      actorUid: 'system_allocation_worker',
      action: 'LEAD_ALLOCATED',
      entityType: 'lead',
      entityId: leadId,
      summary: `Allocated ${lead.serviceId} (${lead.city}) to ${assignedIds.join(', ')}.`,
      createdAt: FieldValue.serverTimestamp(),
    });

    return {
      status: 'allocated' as const,
      assignedProviderIds: assignedIds,
    };
  });
}

export async function reconcilePendingLeads(max = 25): Promise<{
  scanned: number;
  allocated: number;
  pending: number;
  missing: number;
  errors: number;
}> {
  if (!adminDb) return { scanned: 0, allocated: 0, pending: 0, missing: 0, errors: 0 };
  const snapshot = await adminDb
    .collection('leads')
    .where('allocationStatus', 'in', ['pending_allocation', 'allocation_failed'])
    .limit(max)
    .get();

  let allocated = 0;
  let pending = 0;
  let missing = 0;
  let errors = 0;

  for (const docSnap of snapshot.docs) {
    try {
      const result = await allocateLeadById(docSnap.id);
      if (result.status === 'allocated') allocated += 1;
      else if (result.status === 'pending_allocation') pending += 1;
      else if (result.status === 'missing') missing += 1;
    } catch {
      errors += 1;
    }
  }

  return { scanned: snapshot.size, allocated, pending, missing, errors };
}

export async function expireSubscriptions(now = new Date()): Promise<number> {
  if (!adminDb) return 0;
  const snapshot = await adminDb
    .collection('providers')
    .where('subscriptionExpiresAt', '<=', Timestamp.fromDate(now))
    .limit(100)
    .get();

  let expired = 0;
  for (const docSnap of snapshot.docs) {
    const data = docSnap.data();
    if (data.subscriptionStatus !== 'active') continue;
    await docSnap.ref.update({
      subscriptionStatus: 'inactive',
      updatedAt: FieldValue.serverTimestamp(),
    });
    expired += 1;
  }
  return expired;
}
