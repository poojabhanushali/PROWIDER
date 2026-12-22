import {
  collection,
  doc,
  getDoc,
  getDocs,
  limit,
  orderBy,
  query,
  runTransaction,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
  writeBatch,
  Timestamp,
  type Transaction,
} from 'firebase/firestore';
import {
  SERVICE_RULES,
  type ServiceId,
} from '../data/platformData';
import {
  BOOTSTRAPPED_ADMIN_EMAIL,
  OperationType,
  auth,
  db,
  handleFirestoreError,
} from '../lib/firebase';

async function runTransactionWithRetry<T>(
  fn: (tx: Transaction) => Promise<T>,
  attempts = 6
): Promise<T> {
  let lastError: unknown;
  for (let attempt = 0; attempt < attempts; attempt += 1) {
    try {
      return await runTransaction(db, fn);
    } catch (error) {
      lastError = error;
      const delay = 50 * 2 ** attempt + Math.random() * 100;
      await new Promise((resolve) => setTimeout(resolve, delay));
    }
  }
  throw lastError;
}

export interface FirestoreServiceDoc {
  id: ServiceId;
  label: string;
  category: string;
  description: string;
  mandatoryIds: string[];
  optionalPoolIds: string[];
  optionalPickCount: number;
  isActive: boolean;
  updatedAt?: Timestamp;
}

export interface FirestoreProviderDoc {
  id: string;
  businessName: string;
  contactName: string;
  email: string;
  ownerUid?: string;
  serviceIds: string[];
  cities: string[];
  verificationStatus: 'pending' | 'approved' | 'rejected' | 'suspended';
  isActive: boolean;
  monthlyQuota: number;
  subscriptionStatus: 'active' | 'pending' | 'inactive';
  subscriptionExpiresAt?: Timestamp;
  updatedAt?: Timestamp;
}

export interface FirestoreLeadDoc {
  id: string;
  customerName: string;
  normalizedMobile: string;
  city: string;
  serviceId: ServiceId;
  description: string;
  status: 'submitted' | 'allocated' | 'partially_accepted' | 'accepted' | 'completed' | 'cancelled';
  allocationStatus: 'pending_allocation' | 'allocated' | 'allocation_failed';
  allocationReason?: string;
  assignedProviderIds: string[];
  isTestRecord: boolean;
  createdAt?: Timestamp;
  updatedAt?: Timestamp;
}

export interface FirestoreAssignmentDoc {
  id: string;
  leadId: string;
  providerId: string;
  providerOwnerUid?: string;
  customerName: string;
  normalizedMobile: string;
  city: string;
  serviceId: ServiceId;
  description: string;
  roleType: 'mandatory' | 'optional' | 'replacement';
  assignmentStatus: 'assigned' | 'accepted' | 'rejected' | 'completed' | 'replaced';
  rejectionReason?: string;
  notificationStatus: 'pending' | 'sent' | 'failed' | 'retried';
  createdAt?: Timestamp;
  updatedAt?: Timestamp;
}

export interface FirestoreQuotaDoc {
  id: string;
  providerId: string;
  period: string;
  quotaLimit: number;
  leadsReceived: number;
  updatedAt?: Timestamp;
}

export interface FirestoreNotificationDoc {
  id: string;
  assignmentId: string;
  providerId: string;
  type: 'lead_assigned' | 'lead_accepted' | 'lead_rejected' | 'subscription_activated';
  status: 'pending' | 'sent' | 'failed';
  attempts: number;
  lastError?: string;
  createdAt?: Timestamp;
  updatedAt?: Timestamp;
}

export interface FirestoreAuditLogDoc {
  id: string;
  actorUid: string;
  action: string;
  entityType: string;
  entityId: string;
  summary: string;
  createdAt?: Timestamp;
}

export function getCurrentPeriod(): string {
  const now = new Date();
  const year = now.getUTCFullYear();
  const month = String(now.getUTCMonth() + 1).padStart(2, '0');
  return `${year}-${month}`;
}

const SEED_PROVIDERS: Array<Omit<FirestoreProviderDoc, 'updatedAt'>> = [
  { id: 'p1', businessName: 'Provider 1 Solutions', contactName: 'Aarav Shah', email: 'p1@prowider.example', serviceIds: ['service-1', 'service-3'], cities: ['Surat', 'Ahmedabad'], verificationStatus: 'approved', isActive: true, monthlyQuota: 10, subscriptionStatus: 'active' },
  { id: 'p2', businessName: 'Provider 2 Partners', contactName: 'Diya Mehta', email: 'p2@prowider.example', serviceIds: ['service-1', 'service-3'], cities: ['Surat', 'Vadodara'], verificationStatus: 'approved', isActive: true, monthlyQuota: 10, subscriptionStatus: 'active' },
  { id: 'p3', businessName: 'Provider 3 Services', contactName: 'Kabir Joshi', email: 'p3@prowider.example', serviceIds: ['service-1', 'service-3'], cities: ['Surat', 'Rajkot'], verificationStatus: 'approved', isActive: true, monthlyQuota: 10, subscriptionStatus: 'active' },
  { id: 'p4', businessName: 'Provider 4 Group', contactName: 'Meera Desai', email: 'p4@prowider.example', serviceIds: ['service-1', 'service-3'], cities: ['Surat', 'Ahmedabad'], verificationStatus: 'approved', isActive: true, monthlyQuota: 10, subscriptionStatus: 'active' },
  { id: 'p5', businessName: 'Provider 5 Networks', contactName: 'Rohan Nair', email: 'p5@prowider.example', serviceIds: ['service-2', 'service-3'], cities: ['Surat', 'Mumbai'], verificationStatus: 'approved', isActive: true, monthlyQuota: 10, subscriptionStatus: 'active' },
  { id: 'p6', businessName: 'Provider 6 Systems', contactName: 'Sneha Rao', email: 'p6@prowider.example', serviceIds: ['service-2', 'service-3'], cities: ['Surat', 'Pune'], verificationStatus: 'approved', isActive: true, monthlyQuota: 10, subscriptionStatus: 'active' },
  { id: 'p7', businessName: 'Provider 7 Ops', contactName: 'Vikram Iyer', email: 'p7@prowider.example', serviceIds: ['service-2', 'service-3'], cities: ['Surat', 'Mumbai'], verificationStatus: 'approved', isActive: true, monthlyQuota: 10, subscriptionStatus: 'active' },
  { id: 'p8', businessName: 'Provider 8 Field', contactName: 'Nisha Kulkarni', email: 'p8@prowider.example', serviceIds: ['service-2'], cities: ['Surat', 'Navsari'], verificationStatus: 'approved', isActive: true, monthlyQuota: 10, subscriptionStatus: 'active' },
];

export async function ensureUserProfile(): Promise<{ isAdmin: boolean }> {
  const user = auth.currentUser;
  if (!user || !user.email) {
    return { isAdmin: false };
  }
  const userRef = doc(db, 'users', user.uid);
  const isAdmin =
    Boolean(user.emailVerified) &&
    user.email.toLowerCase() === BOOTSTRAPPED_ADMIN_EMAIL.toLowerCase();

  try {
    const snap = await getDoc(userRef);
    if (!snap.exists()) {
      await setDoc(userRef, {
        uid: user.uid,
        email: user.email,
        displayName: (user.displayName || user.email.split('@')[0]).slice(0, 120),
        role: 'customer',
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    } else {
      await updateDoc(userRef, {
        displayName: (user.displayName || user.email.split('@')[0]).slice(0, 120),
        updatedAt: serverTimestamp(),
      });
    }
    if (isAdmin) {
      return { isAdmin: true };
    }
    const adminSnap = await getDoc(doc(db, 'admins', user.uid));
    return { isAdmin: adminSnap.exists() };
  } catch (error) {
    if (isAdmin) return { isAdmin: true };
    handleFirestoreError(error, OperationType.WRITE, `users/${user.uid}`);
  }
}

export async function seedInitialCatalog(): Promise<{ seeded: boolean; message: string }> {
  const user = auth.currentUser;
  if (!user) throw new Error('Sign in as administrator to seed catalog.');
  try {
    const period = getCurrentPeriod();
    const batch = writeBatch(db);

    const [existingServices, existingRotations, existingProviders, existingQuotas] = await Promise.all([
      Promise.all(SERVICE_RULES.map((rule) => getDoc(doc(db, 'services', rule.id)))),
      Promise.all(SERVICE_RULES.map((rule) => getDoc(doc(db, 'rotationState', rule.id)))),
      Promise.all(SEED_PROVIDERS.map((provider) => getDoc(doc(db, 'providers', provider.id)))),
      Promise.all(SEED_PROVIDERS.map((provider) => getDoc(doc(db, 'monthlyQuotas', `${provider.id}_${period}`)))),
    ]);

    SERVICE_RULES.forEach((rule, index) => {
      if (!existingServices[index].exists()) {
        batch.set(doc(db, 'services', rule.id), {
          id: rule.id,
          label: rule.label,
          category: rule.category,
          description: rule.description,
          mandatoryIds: rule.mandatoryIds,
          optionalPoolIds: rule.optionalPoolIds,
          optionalPickCount: rule.optionalPickCount,
          isActive: true,
          updatedAt: serverTimestamp(),
        });
      }
      if (!existingRotations[index].exists()) {
        batch.set(doc(db, 'rotationState', rule.id), {
          serviceId: rule.id,
          rotationIndex: 0,
          lastAssignedProviderIds: [],
          updatedAt: serverTimestamp(),
        });
      }
    });

    SEED_PROVIDERS.forEach((provider, index) => {
      if (!existingProviders[index].exists()) {
        batch.set(doc(db, 'providers', provider.id), {
          ...provider,
          subscriptionExpiresAt: Timestamp.fromMillis(Date.now() + 30 * 24 * 60 * 60 * 1000),
          updatedAt: serverTimestamp(),
        });
      }
      if (!existingQuotas[index].exists()) {
        batch.set(doc(db, 'monthlyQuotas', `${provider.id}_${period}`), {
          id: `${provider.id}_${period}`,
          providerId: provider.id,
          period,
          quotaLimit: provider.monthlyQuota,
          leadsReceived: 0,
          updatedAt: serverTimestamp(),
        });
      }
    });

    const logId = `log_seed_${Date.now()}`;
    batch.set(doc(db, 'auditLogs', logId), {
      id: logId,
      actorUid: user.uid,
      action: 'CATALOG_SEEDED',
      entityType: 'catalog',
      entityId: period,
      summary: 'Ensured 3 services, 8 approved providers (quota 10). Preserved existing quotas and rotation state.',
      createdAt: serverTimestamp(),
    });

    await batch.commit();
    return {
      seeded: true,
      message: 'Catalog ensured: 3 services and 8 providers (quota 10). Existing quotas and rotation preserved.',
    };
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, 'services/providers/monthlyQuotas');
  }
}

export async function submitPublicLead(input: {
  customerName: string;
  normalizedMobile: string;
  city: string;
  serviceId: ServiceId;
  description: string;
}): Promise<{ leadId: string; duplicate: boolean }> {
  const leadId = `${input.normalizedMobile}_${input.serviceId}`;
  const leadRef = doc(db, 'leads', leadId);

  try {
    await setDoc(leadRef, {
      id: leadId,
      customerName: input.customerName,
      normalizedMobile: input.normalizedMobile,
      city: input.city,
      serviceId: input.serviceId,
      description: input.description,
      status: 'submitted',
      allocationStatus: 'pending_allocation',
      assignedProviderIds: [],
      isTestRecord: false,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    const code = (error as { code?: string }).code ?? '';
    const message = error instanceof Error ? error.message : String(error);
    if (code === 'already-exists' || code === 'permission-denied' || message.includes('already-exists') || message.includes('permission-denied')) {
      return { leadId, duplicate: true };
    }
    handleFirestoreError(error, OperationType.CREATE, `leads/${leadId}`);
  }

  // Signal the allocation worker only after the lead is durably persisted.
  fetch('/api/leads', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      customerName: input.customerName,
      mobile: input.normalizedMobile,
      city: input.city,
      serviceId: input.serviceId,
      description: input.description,
    }),
  }).catch(() => undefined);

  return { leadId, duplicate: false };
}

export async function createAndAllocateLeadAsAdmin(input: {
  customerName: string;
  normalizedMobile: string;
  city: string;
  serviceId: ServiceId;
  description: string;
  isTestRecord?: boolean;
}): Promise<{
  leadId: string;
  status: 'allocated' | 'pending_allocation' | 'duplicate';
  assignedProviderIds: string[];
  reason?: string;
}> {
  const user = auth.currentUser;
  if (!user) throw new Error('Admin authentication required.');
  const leadId = `${input.normalizedMobile}_${input.serviceId}`;
  const period = getCurrentPeriod();

  try {
    const result = await runTransactionWithRetry(async (tx) => {
      const leadRef = doc(db, 'leads', leadId);
      const existingLead = await tx.get(leadRef);
      if (existingLead.exists()) {
        return {
          leadId,
          status: 'duplicate' as const,
          assignedProviderIds: [],
          reason: 'Duplicate enquiry: this mobile number already requested this service.',
        };
      }

      const serviceSnap = await tx.get(doc(db, 'services', input.serviceId));
      const service = serviceSnap.exists()
        ? (serviceSnap.data() as FirestoreServiceDoc)
        : null;

      if (!service || !service.isActive) {
        tx.set(leadRef, {
          id: leadId,
          customerName: input.customerName,
          normalizedMobile: input.normalizedMobile,
          city: input.city,
          serviceId: input.serviceId,
          description: input.description,
          status: 'submitted',
          allocationStatus: 'pending_allocation',
          allocationReason: 'Requested service is not active or not seeded yet.',
          assignedProviderIds: [],
          isTestRecord: Boolean(input.isTestRecord),
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
        return {
          leadId,
          status: 'pending_allocation' as const,
          assignedProviderIds: [],
          reason: 'Requested service is not active or not seeded yet.',
        };
      }

      const rotRef = doc(db, 'rotationState', input.serviceId);
      const rotSnap = await tx.get(rotRef);
      const currentRotIndex = rotSnap.exists()
        ? Number((rotSnap.data() as { rotationIndex?: number }).rotationIndex ?? 0)
        : 0;

      const candidateIds = Array.from(new Set([...service.mandatoryIds, ...service.optionalPoolIds]));
      const providerSnaps = await Promise.all(
        candidateIds.map((pid) => tx.get(doc(db, 'providers', pid)))
      );
      const quotaSnaps = await Promise.all(
        candidateIds.map((pid) => tx.get(doc(db, 'monthlyQuotas', `${pid}_${period}`)))
      );

      const providerMap = new Map<string, FirestoreProviderDoc>();
      const quotaMap = new Map<string, number>();
      candidateIds.forEach((pid, idx) => {
        if (providerSnaps[idx].exists()) {
          providerMap.set(pid, providerSnaps[idx].data() as FirestoreProviderDoc);
        }
        const qData = quotaSnaps[idx].exists()
          ? (quotaSnaps[idx].data() as FirestoreQuotaDoc)
          : null;
        quotaMap.set(pid, qData?.leadsReceived ?? 0);
      });

      const isEligible = (pid: string): { ok: boolean; why?: string } => {
        const p = providerMap.get(pid);
        if (!p) return { ok: false, why: `${pid} not found` };
        if (p.verificationStatus !== 'approved') return { ok: false, why: `${p.id} not approved` };
        if (!p.isActive) return { ok: false, why: `${p.id} inactive` };
        if (p.subscriptionStatus !== 'active') return { ok: false, why: `${p.id} subscription inactive` };
        if (!p.subscriptionExpiresAt) return { ok: false, why: `${p.id} subscription expiry missing` };
        if (p.subscriptionExpiresAt.toMillis() <= Date.now()) {
          return { ok: false, why: `${p.id} subscription expired` };
        }
        if (!p.serviceIds.includes(input.serviceId)) return { ok: false, why: `${p.id} lacks service` };
        if (!p.cities.map((c) => c.toLowerCase()).includes(input.city.toLowerCase())) {
          return { ok: false, why: `${p.id} does not cover ${input.city}` };
        }
        const used = quotaMap.get(pid) ?? 0;
        if (used >= p.monthlyQuota) return { ok: false, why: `${p.id} quota exhausted (${used}/${p.monthlyQuota})` };
        return { ok: true };
      };

      const mandatoryFailures: string[] = [];
      for (const pid of service.mandatoryIds) {
        const check = isEligible(pid);
        if (!check.ok) mandatoryFailures.push(check.why ?? pid);
      }

      if (mandatoryFailures.length > 0) {
        const reason = `Mandatory provider unavailable: ${mandatoryFailures.join('; ')}.`;
        tx.set(leadRef, {
          id: leadId,
          customerName: input.customerName,
          normalizedMobile: input.normalizedMobile,
          city: input.city,
          serviceId: input.serviceId,
          description: input.description,
          status: 'submitted',
          allocationStatus: 'pending_allocation',
          allocationReason: reason.slice(0, 500),
          assignedProviderIds: [],
          isTestRecord: Boolean(input.isTestRecord),
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
        return { leadId, status: 'pending_allocation' as const, assignedProviderIds: [], reason };
      }

      const mandatorySet = new Set(service.mandatoryIds);
      const eligibleOptionals = service.optionalPoolIds.filter(
        (pid) => !mandatorySet.has(pid) && isEligible(pid).ok
      );

      if (eligibleOptionals.length < service.optionalPickCount) {
        const reason = `Insufficient eligible optional providers in ${input.city} (${eligibleOptionals.length}/${service.optionalPickCount}).`;
        tx.set(leadRef, {
          id: leadId,
          customerName: input.customerName,
          normalizedMobile: input.normalizedMobile,
          city: input.city,
          serviceId: input.serviceId,
          description: input.description,
          status: 'submitted',
          allocationStatus: 'pending_allocation',
          allocationReason: reason.slice(0, 500),
          assignedProviderIds: [],
          isTestRecord: Boolean(input.isTestRecord),
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
        return { leadId, status: 'pending_allocation' as const, assignedProviderIds: [], reason };
      }

      const startIdx =
        ((Math.trunc(currentRotIndex) % eligibleOptionals.length) + eligibleOptionals.length) %
        eligibleOptionals.length;
      const pickedOptionals: string[] = [];
      for (let i = 0; i < service.optionalPickCount; i += 1) {
        pickedOptionals.push(eligibleOptionals[(startIdx + i) % eligibleOptionals.length]);
      }

      const assignedIds = [...service.mandatoryIds, ...pickedOptionals];
      const nextRotIndex = (startIdx + service.optionalPickCount) % eligibleOptionals.length;

      tx.set(leadRef, {
        id: leadId,
        customerName: input.customerName,
        normalizedMobile: input.normalizedMobile,
        city: input.city,
        serviceId: input.serviceId,
        description: input.description,
        status: 'allocated',
        allocationStatus: 'allocated',
        assignedProviderIds: assignedIds,
        isTestRecord: Boolean(input.isTestRecord),
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });

      for (const pid of assignedIds) {
        const provider = providerMap.get(pid)!;
        const assignmentId = `${leadId}_${pid}`;
        const assignmentPayload: Record<string, unknown> = {
          id: assignmentId,
          leadId,
          providerId: pid,
          customerName: input.customerName,
          normalizedMobile: input.normalizedMobile,
          city: input.city,
          serviceId: input.serviceId,
          description: input.description,
          roleType: mandatorySet.has(pid) ? 'mandatory' : 'optional',
          assignmentStatus: 'assigned',
          notificationStatus: 'pending',
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        };
        if (provider.ownerUid) {
          assignmentPayload.providerOwnerUid = provider.ownerUid;
        }
        tx.set(doc(db, 'assignments', assignmentId), assignmentPayload);

        const nextUsed = (quotaMap.get(pid) ?? 0) + 1;
        tx.set(doc(db, 'monthlyQuotas', `${pid}_${period}`), {
          id: `${pid}_${period}`,
          providerId: pid,
          period,
          quotaLimit: provider.monthlyQuota,
          leadsReceived: nextUsed,
          updatedAt: serverTimestamp(),
        });

        const notifId = `notif_${assignmentId}`;
        tx.set(doc(db, 'notifications', notifId), {
          id: notifId,
          assignmentId,
          providerId: pid,
          type: 'lead_assigned',
          status: 'pending',
          attempts: 0,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
      }

      tx.set(rotRef, {
        serviceId: input.serviceId,
        rotationIndex: nextRotIndex,
        lastAssignedProviderIds: assignedIds,
        updatedAt: serverTimestamp(),
      });

      const logId = `log_alloc_${Date.now()}_${input.serviceId}`;
      tx.set(doc(db, 'auditLogs', logId), {
        id: logId,
        actorUid: user.uid,
        action: 'LEAD_ALLOCATED',
        entityType: 'lead',
        entityId: leadId,
        summary: `Allocated ${input.serviceId} (${input.city}) to ${assignedIds.join(', ')}.`,
        createdAt: serverTimestamp(),
      });

      return { leadId, status: 'allocated' as const, assignedProviderIds: assignedIds };
    });

    if (result.status === 'allocated') {
      fetch('/api/leads', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          customerName: input.customerName,
          mobile: input.normalizedMobile,
          city: input.city,
          serviceId: input.serviceId,
          description: input.description,
        }),
      }).catch(() => undefined);
    }

    return result;
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, `leads/${leadId}`);
  }
}

export async function updateProviderStatus(
  providerId: string,
  patch: Partial<Pick<FirestoreProviderDoc, 'isActive' | 'verificationStatus' | 'subscriptionStatus'>>
): Promise<void> {
  const user = auth.currentUser;
  if (!user) throw new Error('Admin authentication required.');
  try {
    await updateDoc(doc(db, 'providers', providerId), {
      ...patch,
      updatedAt: serverTimestamp(),
    });
    const logId = `log_prov_${Date.now()}_${providerId}`;
    await setDoc(doc(db, 'auditLogs', logId), {
      id: logId,
      actorUid: user.uid,
      action: 'PROVIDER_UPDATED',
      entityType: 'provider',
      entityId: providerId,
      summary: `Updated ${providerId}: ${JSON.stringify(patch).slice(0, 200)}`,
      createdAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `providers/${providerId}`);
  }
}

export async function updateAssignmentStatus(
  assignmentId: string,
  status: 'accepted' | 'rejected' | 'completed',
  rejectionReason?: string
): Promise<void> {
  try {
    const payload: Record<string, unknown> = {
      assignmentStatus: status,
      updatedAt: serverTimestamp(),
    };
    if (status === 'rejected' && rejectionReason) {
      payload.rejectionReason = rejectionReason.trim().slice(0, 300);
    }
    await updateDoc(doc(db, 'assignments', assignmentId), payload);
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `assignments/${assignmentId}`);
  }
}

export async function retryNotificationJob(notificationId: string): Promise<void> {
  const user = auth.currentUser;
  if (!user) throw new Error('Admin authentication required.');
  try {
    const ref = doc(db, 'notifications', notificationId);
    const snap = await getDoc(ref);
    if (!snap.exists()) return;
    const current = snap.data() as FirestoreNotificationDoc;
    await updateDoc(ref, {
      status: 'pending',
      lastError: '',
      updatedAt: serverTimestamp(),
    });
    await updateDoc(doc(db, 'assignments', current.assignmentId), {
      notificationStatus: 'retried',
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `notifications/${notificationId}`);
  }
}

export async function fetchAdminSnapshot() {
  try {
    const [providersSnap, leadsSnap, assignmentsSnap, quotasSnap, notificationsSnap, logsSnap] =
      await Promise.all([
        getDocs(query(collection(db, 'providers'), limit(50))),
        getDocs(query(collection(db, 'leads'), orderBy('createdAt', 'desc'), limit(50))),
        getDocs(query(collection(db, 'assignments'), orderBy('createdAt', 'desc'), limit(100))),
        getDocs(query(collection(db, 'monthlyQuotas'), where('period', '==', getCurrentPeriod()), limit(50))),
        getDocs(query(collection(db, 'notifications'), orderBy('createdAt', 'desc'), limit(50))),
        getDocs(query(collection(db, 'auditLogs'), orderBy('createdAt', 'desc'), limit(30))),
      ]);

    return {
      providers: providersSnap.docs.map((d) => d.data() as FirestoreProviderDoc),
      leads: leadsSnap.docs.map((d) => d.data() as FirestoreLeadDoc),
      assignments: assignmentsSnap.docs.map((d) => d.data() as FirestoreAssignmentDoc),
      quotas: quotasSnap.docs.map((d) => d.data() as FirestoreQuotaDoc),
      notifications: notificationsSnap.docs.map((d) => d.data() as FirestoreNotificationDoc),
      auditLogs: logsSnap.docs.map((d) => d.data() as FirestoreAuditLogDoc),
    };
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, 'admin_snapshot');
  }
}
