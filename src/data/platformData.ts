export type ServiceId = 'service-1' | 'service-2' | 'service-3';

export interface ProviderPreview {
  id: string;
  name: string;
  role: 'Mandatory' | 'Optional';
  cityCoverage: string;
  usedQuota: number;
  monthlyQuota: number;
}

export interface ServiceRule {
  id: ServiceId;
  label: string;
  title: string;
  category: string;
  description: string;
  summary: string;
  mandatoryLabel: string;
  optionalLabel: string;
  mandatoryIds: string[];
  optionalPoolIds: string[];
  optionalPickCount: number;
  providers: ProviderPreview[];
}

export const SERVICE_RULES: ServiceRule[] = [
  {
    id: 'service-1',
    label: 'Service 1',
    title: 'Primary Service Allocation',
    category: 'Core Operations',
    description:
      'Routes customer enquiries to one anchor provider and two rotating regional partners covering the requested city.',
    summary: 'Provider 1 is mandatory. Two additional providers rotate fairly from Providers 2, 3, and 4.',
    mandatoryLabel: 'Provider 1',
    optionalLabel: '2 from Providers 2, 3, 4',
    mandatoryIds: ['p1'],
    optionalPoolIds: ['p2', 'p3', 'p4'],
    optionalPickCount: 2,
    providers: [
      { id: 'p1', name: 'Provider 1', role: 'Mandatory', cityCoverage: 'Surat · Ahmedabad', usedQuota: 4, monthlyQuota: 10 },
      { id: 'p2', name: 'Provider 2', role: 'Optional', cityCoverage: 'Surat · Vadodara', usedQuota: 3, monthlyQuota: 10 },
      { id: 'p3', name: 'Provider 3', role: 'Optional', cityCoverage: 'Surat · Rajkot', usedQuota: 3, monthlyQuota: 10 },
      { id: 'p4', name: 'Provider 4', role: 'Optional', cityCoverage: 'Surat · Ahmedabad', usedQuota: 2, monthlyQuota: 10 },
    ],
  },
  {
    id: 'service-2',
    label: 'Service 2',
    title: 'Secondary Service Allocation',
    category: 'Regional Network',
    description:
      'Assigns leads to a dedicated lead partner plus two rotating specialists with verified service-area coverage and open quota.',
    summary: 'Provider 5 is mandatory. Two additional providers rotate fairly from Providers 6, 7, and 8.',
    mandatoryLabel: 'Provider 5',
    optionalLabel: '2 from Providers 6, 7, 8',
    mandatoryIds: ['p5'],
    optionalPoolIds: ['p6', 'p7', 'p8'],
    optionalPickCount: 2,
    providers: [
      { id: 'p5', name: 'Provider 5', role: 'Mandatory', cityCoverage: 'Surat · Mumbai', usedQuota: 5, monthlyQuota: 10 },
      { id: 'p6', name: 'Provider 6', role: 'Optional', cityCoverage: 'Surat · Pune', usedQuota: 4, monthlyQuota: 10 },
      { id: 'p7', name: 'Provider 7', role: 'Optional', cityCoverage: 'Surat · Mumbai', usedQuota: 3, monthlyQuota: 10 },
      { id: 'p8', name: 'Provider 8', role: 'Optional', cityCoverage: 'Surat · Navsari', usedQuota: 3, monthlyQuota: 10 },
    ],
  },
  {
    id: 'service-3',
    label: 'Service 3',
    title: 'Cross-Pool Service Allocation',
    category: 'Shared Coverage',
    description:
      'Pairs two mandatory anchor providers with one rotating specialist drawn across the full active provider network.',
    summary: 'Providers 1 and 4 are mandatory. One additional provider rotates from Providers 2, 3, 5, 6, and 7.',
    mandatoryLabel: 'Providers 1 & 4',
    optionalLabel: '1 from Providers 2, 3, 5, 6, 7',
    mandatoryIds: ['p1', 'p4'],
    optionalPoolIds: ['p2', 'p3', 'p5', 'p6', 'p7'],
    optionalPickCount: 1,
    providers: [
      { id: 'p1', name: 'Provider 1', role: 'Mandatory', cityCoverage: 'Surat · Ahmedabad', usedQuota: 4, monthlyQuota: 10 },
      { id: 'p4', name: 'Provider 4', role: 'Mandatory', cityCoverage: 'Surat · Ahmedabad', usedQuota: 2, monthlyQuota: 10 },
      { id: 'p2', name: 'Provider 2', role: 'Optional', cityCoverage: 'Surat · Vadodara', usedQuota: 3, monthlyQuota: 10 },
      { id: 'p3', name: 'Provider 3', role: 'Optional', cityCoverage: 'Surat · Rajkot', usedQuota: 3, monthlyQuota: 10 },
      { id: 'p5', name: 'Provider 5', role: 'Optional', cityCoverage: 'Surat · Mumbai', usedQuota: 5, monthlyQuota: 10 },
      { id: 'p6', name: 'Provider 6', role: 'Optional', cityCoverage: 'Surat · Pune', usedQuota: 4, monthlyQuota: 10 },
      { id: 'p7', name: 'Provider 7', role: 'Optional', cityCoverage: 'Surat · Mumbai', usedQuota: 3, monthlyQuota: 10 },
    ],
  },
];

function normalizeOffset(offset: number, length: number): number {
  if (length <= 0 || !Number.isFinite(offset)) {
    return 0;
  }
  const intOffset = Math.trunc(offset);
  return ((intOffset % length) + length) % length;
}

export function selectAssignedProviderIds(rule: ServiceRule, rotationOffset: number): string[] {
  const mandatorySet = new Set(rule.mandatoryIds);
  const eligiblePool = rule.optionalPoolIds.filter((id) => !mandatorySet.has(id));
  const poolLen = eligiblePool.length;
  const pickCount = Math.min(Math.max(0, rule.optionalPickCount), poolLen);
  const startIndex = normalizeOffset(rotationOffset, poolLen);

  const pickedOptionals: string[] = [];
  for (let i = 0; i < pickCount; i += 1) {
    pickedOptionals.push(eligiblePool[(startIndex + i) % poolLen]);
  }
  return [...mandatorySet, ...pickedOptionals];
}

export interface AllocationEvaluation {
  status: 'allocated' | 'pending_allocation';
  assignedIds: string[];
  reason?: string;
  nextRotationOffset: number;
}

function coversCity(provider: ProviderPreview, city: string): boolean {
  const target = city.trim().toLowerCase();
  if (!target) {
    return false;
  }
  return provider.cityCoverage
    .split('·')
    .map((entry) => entry.trim().toLowerCase())
    .includes(target);
}

export function evaluatePreviewAllocation(
  rule: ServiceRule,
  city: string,
  rotationOffset: number,
  usedQuotaOverrides: Record<string, number> = {}
): AllocationEvaluation {
  const getUsed = (provider: ProviderPreview) =>
    usedQuotaOverrides[provider.id] ?? provider.usedQuota;

  const isEligible = (provider: ProviderPreview) =>
    coversCity(provider, city) && getUsed(provider) < provider.monthlyQuota;

  const providerMap = new Map(rule.providers.map((provider) => [provider.id, provider]));
  const missingMandatory: string[] = [];

  for (const id of rule.mandatoryIds) {
    const provider = providerMap.get(id);
    if (!provider) {
      missingMandatory.push(`${id} (not found)`);
      continue;
    }
    if (!coversCity(provider, city)) {
      missingMandatory.push(`${provider.name} (does not cover ${city})`);
    } else if (getUsed(provider) >= provider.monthlyQuota) {
      missingMandatory.push(`${provider.name} (quota exhausted ${getUsed(provider)}/${provider.monthlyQuota})`);
    }
  }

  if (missingMandatory.length > 0) {
    return {
      status: 'pending_allocation',
      assignedIds: [],
      reason: `Mandatory provider unavailable: ${missingMandatory.join('; ')}.`,
      nextRotationOffset: rotationOffset,
    };
  }

  const mandatorySet = new Set(rule.mandatoryIds);
  const eligibleOptionals = rule.optionalPoolIds.filter((id) => {
    if (mandatorySet.has(id)) {
      return false;
    }
    const provider = providerMap.get(id);
    return provider ? isEligible(provider) : false;
  });

  if (eligibleOptionals.length < rule.optionalPickCount) {
    return {
      status: 'pending_allocation',
      assignedIds: [],
      reason: `Insufficient eligible optional providers in ${city} (${eligibleOptionals.length} available, ${rule.optionalPickCount} required).`,
      nextRotationOffset: rotationOffset,
    };
  }

  const poolLen = eligibleOptionals.length;
  const startIndex = normalizeOffset(rotationOffset, poolLen);
  const pickedOptionals: string[] = [];
  for (let i = 0; i < rule.optionalPickCount; i += 1) {
    pickedOptionals.push(eligibleOptionals[(startIndex + i) % poolLen]);
  }

  return {
    status: 'allocated',
    assignedIds: [...rule.mandatoryIds, ...pickedOptionals],
    nextRotationOffset: (startIndex + rule.optionalPickCount) % poolLen,
  };
}

export interface EnquiryInput {
  customerName: string;
  mobile: string;
  city: string;
  serviceId: string;
  description: string;
}

export type EnquiryValidationResult =
  | {
      ok: true;
      data: {
        customerName: string;
        normalizedMobile: string;
        city: string;
        serviceId: ServiceId;
        description: string;
      };
    }
  | { ok: false; error: string };

export const ENQUIRY_LIMITS = {
  NAME_MIN: 2,
  NAME_MAX: 120,
  DESC_MIN: 10,
  DESC_MAX: 1000,
  MOBILE_MAX_RAW: 20,
} as const;

export function normalizeMobileNumber(rawMobile: string): string {
  const digits = rawMobile.replace(/\D/g, '');
  if (digits.length === 12 && digits.startsWith('91')) {
    return digits.slice(2);
  }
  return digits;
}

export function validateEnquiryInput(input: EnquiryInput): EnquiryValidationResult {
  const trimmedName = input.customerName.trim();
  const normalizedMobile = normalizeMobileNumber(input.mobile);
  const trimmedCity = input.city.trim();
  const trimmedDesc = input.description.trim();

  if (trimmedName.length < ENQUIRY_LIMITS.NAME_MIN || trimmedName.length > ENQUIRY_LIMITS.NAME_MAX) {
    return {
      ok: false,
      error: `Please enter a full name between ${ENQUIRY_LIMITS.NAME_MIN} and ${ENQUIRY_LIMITS.NAME_MAX} characters.`,
    };
  }

  if (input.mobile.trim().length === 0) {
    return {
      ok: false,
      error: 'Please enter a valid 10-digit mobile number (optional +91 country code allowed).',
    };
  }

  if (!/^[\d\s+\-()]+$/.test(input.mobile.trim())) {
    return {
      ok: false,
      error: 'Mobile number may only contain digits and standard formatting (+, -, spaces, parentheses).',
    };
  }

  if (!/^\d{10}$/.test(normalizedMobile)) {
    return {
      ok: false,
      error: 'Please enter a valid 10-digit mobile number (optional +91 country code allowed).',
    };
  }

  if (!AVAILABLE_CITIES.includes(trimmedCity)) {
    return {
      ok: false,
      error: 'Please select a supported city from the list.',
    };
  }

  const matchedService = SERVICE_RULES.find((rule) => rule.id === input.serviceId);
  if (!matchedService) {
    return {
      ok: false,
      error: 'Please select a valid service.',
    };
  }

  if (trimmedDesc.length < ENQUIRY_LIMITS.DESC_MIN || trimmedDesc.length > ENQUIRY_LIMITS.DESC_MAX) {
    return {
      ok: false,
      error: `Please describe your requirement between ${ENQUIRY_LIMITS.DESC_MIN} and ${ENQUIRY_LIMITS.DESC_MAX} characters.`,
    };
  }

  return {
    ok: true,
    data: {
      customerName: trimmedName,
      normalizedMobile,
      city: trimmedCity,
      serviceId: matchedService.id,
      description: trimmedDesc,
    },
  };
}

export interface PlatformStat {
  label: string;
  value: string;
  note: string;
}

export const PLATFORM_SPECS: PlatformStat[] = [
  { label: 'Recipients per lead', value: '3 providers', note: 'Mandatory + rotated pool' },
  { label: 'Default monthly quota', value: '10 leads', note: 'Atomic per-provider cap' },
  { label: 'Configured services', value: '3 rule sets', note: 'Across 8 provider slots' },
  { label: 'Duplicate safeguard', value: 'Mobile + Service', note: 'Unique enquiry constraint' },
];

export type FeatureIconKey =
  | 'target'
  | 'map-pin'
  | 'scale'
  | 'refresh-cw'
  | 'lock'
  | 'bar-chart';

export interface FeatureItem {
  icon: FeatureIconKey;
  title: string;
  description: string;
  meta: string;
}

export const FEATURES: FeatureItem[] = [
  {
    icon: 'target',
    title: 'Deterministic 3-Provider Matching',
    description:
      'Every eligible enquiry routes to exactly three verified providers according to stored mandatory and optional pool rules—never random broadcasts.',
    meta: 'Zero partial allocations',
  },
  {
    icon: 'map-pin',
    title: 'Normalized Location Eligibility',
    description:
      'Checks structured city and service-area coverage before selection, ensuring enquiries only reach providers operating in the requested location.',
    meta: 'Multi-city service areas',
  },
  {
    icon: 'scale',
    title: 'Fair Rotation & Quota Protection',
    description:
      'Persistent round-robin rotation spreads optional leads evenly while monthly quota checks stop any provider from exceeding their active limit.',
    meta: 'Restart-safe rotation state',
  },
  {
    icon: 'refresh-cw',
    title: 'Lifecycle & Replacement History',
    description:
      'Track assigned, accepted, rejected, and completed states. Optional rejections trigger clean replacements while keeping rejected records auditable.',
    meta: 'Full assignment timeline',
  },
  {
    icon: 'lock',
    title: 'Verified Webhooks & Subscriptions',
    description:
      'Subscriptions activate strictly from HMAC-SHA256 verified webhook events with unique IDs to prevent duplicate handling or double quota resets.',
    meta: 'Idempotent event processing',
  },
  {
    icon: 'bar-chart',
    title: 'Role-Isolated Dashboards & Audits',
    description:
      'Customers submit with zero friction, providers view only authorized leads, and admins monitor quotas, retries, and immutable audit records.',
    meta: 'Customer · Provider · Admin',
  },
];

export interface WorkflowStep {
  number: string;
  title: string;
  description: string;
  output: string;
}

export const HOW_IT_WORKS_STEPS: WorkflowStep[] = [
  {
    number: '01',
    title: 'Customer Submits Enquiry',
    description:
      'Selects a service, enters city and requirement details, and submits without mandatory signup. Duplicate mobile-and-service pairs are blocked immediately.',
    output: 'Validated lead record created',
  },
  {
    number: '02',
    title: 'Engine Assigns 3 Eligible Providers',
    description:
      'Verifies approval status, active flag, service match, city coverage, subscription validity, and open quota—then allocates mandatory and rotated providers atomically.',
    output: '3 distinct active assignments',
  },
  {
    number: '03',
    title: 'Providers Respond & Admins Monitor',
    description:
      'Selected providers receive alerts to accept or reject with reasons. Optional rejections rotate replacements automatically while every event remains auditable.',
    output: 'Real-time status & audit log',
  },
];

export interface PlatformRole {
  name: string;
  audience: string;
  summary: string;
  capabilities: string[];
}

export const PLATFORM_ROLES: PlatformRole[] = [
  {
    name: 'Customer',
    audience: 'Public enquiry flow',
    summary: 'Fast, trustworthy request submission with zero provider guesswork.',
    capabilities: [
      'Discover services organized by clear categories',
      'Submit city-specific requirements in one screen',
      'Receive immediate allocation confirmation status',
    ],
  },
  {
    name: 'Service Provider',
    audience: 'Authorized portal',
    summary: 'Focused workspace restricted strictly to each provider’s own leads.',
    capabilities: [
      'Track new leads, monthly quota, and subscription state',
      'Accept or reject leads with recorded reasons',
      'Update progress statuses from intake to completion',
    ],
  },
  {
    name: 'Administrator',
    audience: 'Operations console',
    summary: 'Complete visibility across providers, allocation rules, and compliance.',
    capabilities: [
      'Approve, reject, or suspend provider accounts',
      'Inspect pending allocations, rotation, and retries',
      'Audit payments, notifications, and system events',
    ],
  },
];

export const AVAILABLE_CITIES = [
  'Surat',
  'Ahmedabad',
  'Vadodara',
  'Rajkot',
  'Mumbai',
  'Pune',
];
