export interface AllocationServiceRule {
  id: string;
  mandatoryIds: string[];
  optionalPoolIds: string[];
  optionalPickCount: number;
  isActive: boolean;
}

export interface AllocationProvider {
  id: string;
  verificationStatus: string;
  isActive: boolean;
  subscriptionStatus: string;
  subscriptionExpiresAtMs?: number | null;
  serviceIds: string[];
  cities: string[];
  monthlyQuota: number;
  used: number;
}

export interface AllocationDecision {
  status: 'allocated' | 'pending_allocation';
  assignedIds: string[];
  reason?: string;
  nextRotationIndex: number;
}

function coversCity(provider: AllocationProvider, city: string): boolean {
  const target = city.trim().toLowerCase();
  if (!target) return false;
  return provider.cities.map((entry) => entry.trim().toLowerCase()).includes(target);
}

export function providerIneligibilityReason(
  provider: AllocationProvider,
  serviceId: string,
  city: string,
  nowMs: number
): string | null {
  if (provider.verificationStatus !== 'approved') return 'not approved';
  if (!provider.isActive) return 'inactive';
  if (provider.subscriptionStatus !== 'active') return 'subscription inactive';
  if (typeof provider.subscriptionExpiresAtMs !== 'number') return 'subscription expiry missing';
  if (provider.subscriptionExpiresAtMs <= nowMs) return 'subscription expired';
  if (!provider.serviceIds.includes(serviceId)) return 'lacks service';
  if (!coversCity(provider, city)) return `does not cover ${city}`;
  if (provider.used >= provider.monthlyQuota) {
    return `quota exhausted (${provider.used}/${provider.monthlyQuota})`;
  }
  return null;
}

export function decideAllocation(input: {
  service: AllocationServiceRule;
  candidates: AllocationProvider[];
  city: string;
  rotationIndex: number;
  nowMs: number;
}): AllocationDecision {
  const { service, candidates, city, nowMs } = input;
  const rotationIndex = Number.isFinite(input.rotationIndex) ? input.rotationIndex : 0;

  if (!service.isActive) {
    return {
      status: 'pending_allocation',
      assignedIds: [],
      reason: 'Requested service is not active.',
      nextRotationIndex: rotationIndex,
    };
  }

  const byId = new Map(candidates.map((provider) => [provider.id, provider]));
  const mandatorySet = new Set(service.mandatoryIds);
  const mandatoryFailures: string[] = [];

  for (const id of service.mandatoryIds) {
    const provider = byId.get(id);
    if (!provider) {
      mandatoryFailures.push(`${id} (not found)`);
      continue;
    }
    const why = providerIneligibilityReason(provider, service.id, city, nowMs);
    if (why) mandatoryFailures.push(`${provider.id} ${why}`);
  }

  if (mandatoryFailures.length > 0) {
    return {
      status: 'pending_allocation',
      assignedIds: [],
      reason: `Mandatory provider unavailable: ${mandatoryFailures.join('; ')}.`,
      nextRotationIndex: rotationIndex,
    };
  }

  const eligibleOptionals = service.optionalPoolIds.filter((id) => {
    if (mandatorySet.has(id)) return false;
    const provider = byId.get(id);
    return provider ? providerIneligibilityReason(provider, service.id, city, nowMs) === null : false;
  });

  if (eligibleOptionals.length < service.optionalPickCount) {
    return {
      status: 'pending_allocation',
      assignedIds: [],
      reason: `Insufficient eligible optional providers in ${city} (${eligibleOptionals.length} available, ${service.optionalPickCount} required).`,
      nextRotationIndex: rotationIndex,
    };
  }

  const poolLength = eligibleOptionals.length;
  const startIndex = ((Math.trunc(rotationIndex) % poolLength) + poolLength) % poolLength;
  const pickedOptionals: string[] = [];
  for (let i = 0; i < service.optionalPickCount; i += 1) {
    pickedOptionals.push(eligibleOptionals[(startIndex + i) % poolLength]);
  }

  return {
    status: 'allocated',
    assignedIds: [...service.mandatoryIds, ...pickedOptionals],
    nextRotationIndex: (startIndex + service.optionalPickCount) % poolLength,
  };
}
