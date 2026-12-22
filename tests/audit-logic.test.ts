import assert from 'node:assert/strict';
import {
  SERVICE_RULES,
  evaluatePreviewAllocation,
  normalizeMobileNumber,
  selectAssignedProviderIds,
  validateEnquiryInput,
} from '../src/data/platformData';

const results: Array<{ name: string; pass: boolean }> = [];

function test(name: string, fn: () => void) {
  try {
    fn();
    results.push({ name, pass: true });
    console.log(`PASS  ${name}`);
  } catch (err) {
    results.push({ name, pass: false });
    console.error(`FAIL  ${name}:`, err instanceof Error ? err.message : err);
  }
}

const s1 = SERVICE_RULES.find((r) => r.id === 'service-1')!;
const s2 = SERVICE_RULES.find((r) => r.id === 'service-2')!;
const s3 = SERVICE_RULES.find((r) => r.id === 'service-3')!;

test('Exactly 3 services and 8 unique providers configured with quota 10', () => {
  assert.equal(SERVICE_RULES.length, 3);
  const allProviders = new Map<string, number>();
  for (const rule of SERVICE_RULES) {
    for (const p of rule.providers) {
      assert.equal(p.monthlyQuota, 10);
      allProviders.set(p.id, p.monthlyQuota);
    }
  }
  assert.equal(allProviders.size, 8);
});

test('Service 1 rule: p1 mandatory + 2 from [p2,p3,p4]', () => {
  const assigned = selectAssignedProviderIds(s1, 0);
  assert.equal(assigned.length, 3);
  assert.equal(new Set(assigned).size, 3);
  assert.ok(assigned.includes('p1'));
  assert.deepEqual(assigned.filter((id) => id !== 'p1'), ['p2', 'p3']);
});

test('Service 2 rule: p5 mandatory + 2 from [p6,p7,p8]', () => {
  const assigned = selectAssignedProviderIds(s2, 0);
  assert.equal(assigned.length, 3);
  assert.equal(new Set(assigned).size, 3);
  assert.ok(assigned.includes('p5'));
  assert.deepEqual(assigned.filter((id) => id !== 'p5'), ['p6', 'p7']);
});

test('Service 3 rule: p1 & p4 mandatory + 1 from [p2,p3,p5,p6,p7,p8]', () => {
  const assigned = selectAssignedProviderIds(s3, 0);
  assert.equal(assigned.length, 3);
  assert.equal(new Set(assigned).size, 3);
  assert.ok(assigned.includes('p1'));
  assert.ok(assigned.includes('p4'));
  assert.deepEqual(assigned.filter((id) => id !== 'p1' && id !== 'p4'), ['p2']);
});

test('Service 3 full round-robin cycles through all 5 optional providers fairly', () => {
  let offset = 0;
  const picked: string[] = [];
  for (let i = 0; i < 5; i += 1) {
    const res = evaluatePreviewAllocation(s3, 'Surat', offset);
    assert.equal(res.status, 'allocated');
    assert.equal(res.assignedIds.length, 3);
    assert.ok(res.assignedIds.includes('p1'));
    assert.ok(res.assignedIds.includes('p4'));
    picked.push(res.assignedIds.find((id) => id !== 'p1' && id !== 'p4')!);
    offset = res.nextRotationOffset;
  }
  assert.deepEqual(picked, ['p2', 'p3', 'p5', 'p6', 'p7']);
});

test('Service 2 full round-robin cycles cleanly in Surat', () => {
  const r1 = evaluatePreviewAllocation(s2, 'Surat', 0);
  const r2 = evaluatePreviewAllocation(s2, 'Surat', r1.nextRotationOffset);
  assert.equal(r1.status, 'allocated');
  assert.equal(r2.status, 'allocated');
  assert.deepEqual(r1.assignedIds, ['p5', 'p6', 'p7']);
  assert.deepEqual(r2.assignedIds, ['p5', 'p8', 'p6']);
});

test('Regression: negative, fractional, and NaN offsets never produce undefined IDs', () => {
  for (const rule of SERVICE_RULES) {
    for (const offset of [-1, -7, -100, 1.9, NaN, Infinity]) {
      const assigned = selectAssignedProviderIds(rule, offset);
      assert.equal(assigned.length, 3);
      assert.equal(new Set(assigned).size, 3);
      assert.ok(assigned.every((id) => typeof id === 'string' && id.length > 0));
    }
  }
});

test('City coverage check returns pending_allocation when mandatory provider lacks coverage', () => {
  const res = evaluatePreviewAllocation(s1, 'Pune', 0);
  assert.equal(res.status, 'pending_allocation');
  assert.equal(res.assignedIds.length, 0);
  assert.match(res.reason ?? '', /Mandatory provider unavailable/);
});

test('Quota boundary: 9/10 is eligible and 10/10 blocks allocation without substitution', () => {
  const nineUsed = evaluatePreviewAllocation(s1, 'Surat', 0, { p1: 9 });
  assert.equal(nineUsed.status, 'allocated');
  assert.ok(nineUsed.assignedIds.includes('p1'));

  const tenUsed = evaluatePreviewAllocation(s1, 'Surat', 0, { p1: 10 });
  assert.equal(tenUsed.status, 'pending_allocation');
  assert.equal(tenUsed.assignedIds.length, 0);
  assert.match(tenUsed.reason ?? '', /quota exhausted/);
});

test('Quota exhaustion on optional pool returns pending_allocation when fewer than required remain', () => {
  const res = evaluatePreviewAllocation(s1, 'Surat', 0, { p2: 10, p3: 10 });
  assert.equal(res.status, 'pending_allocation');
  assert.equal(res.assignedIds.length, 0);
  assert.match(res.reason ?? '', /Insufficient eligible optional providers/);
});

test('Mobile formatting normalization produces identical dedupe key across formats', () => {
  assert.equal(normalizeMobileNumber('+91 98765-43210'), '9876543210');
  assert.equal(normalizeMobileNumber('(987) 654-3210'), '9876543210');
  assert.equal(normalizeMobileNumber('9876543210'), '9876543210');
});

test('Regression: mobile rejects invalid alpha, script, and SQL-like characters', () => {
  for (const badMobile of [
    '',
    '   ',
    '98765abc43210',
    '98765<script>43210',
    '98765;DROP TABLE',
    '12345',
    '999999999999999',
  ]) {
    const res = validateEnquiryInput({
      customerName: 'Ananya Patel',
      mobile: badMobile,
      city: 'Surat',
      serviceId: 'service-1',
      description: 'Valid test description text.',
    });
    assert.equal(res.ok, false, `Expected rejection for mobile: ${badMobile}`);
  }
});

test('Boundary validation: name (1/2/120/121), description (9/10/1000/1001), city, service', () => {
  const base = {
    customerName: 'Ananya Patel',
    mobile: '+91 98765 43210',
    city: 'Surat',
    serviceId: 'service-1',
    description: 'Need full onboarding support.',
  };
  assert.equal(validateEnquiryInput(base).ok, true);
  assert.equal(validateEnquiryInput({ ...base, customerName: 'A' }).ok, false);
  assert.equal(validateEnquiryInput({ ...base, customerName: 'Ab' }).ok, true);
  assert.equal(validateEnquiryInput({ ...base, customerName: 'x'.repeat(120) }).ok, true);
  assert.equal(validateEnquiryInput({ ...base, customerName: 'x'.repeat(121) }).ok, false);
  assert.equal(validateEnquiryInput({ ...base, description: '123456789' }).ok, false);
  assert.equal(validateEnquiryInput({ ...base, description: '1234567890' }).ok, true);
  assert.equal(validateEnquiryInput({ ...base, description: 'x'.repeat(1000) }).ok, true);
  assert.equal(validateEnquiryInput({ ...base, description: 'x'.repeat(1001) }).ok, false);
  assert.equal(validateEnquiryInput({ ...base, city: 'UnknownCity' }).ok, false);
  assert.equal(validateEnquiryInput({ ...base, serviceId: 'service-99' }).ok, false);
});

const failed = results.filter((r) => !r.pass).length;
console.log(`\nSummary: ${results.length - failed}/${results.length} passed, ${failed} failed.`);
if (failed > 0) {
  process.exit(1);
}
