# PROWIDER — Independent AI Verification (Agent 2)

**Date:** 2026-12-22
**Role:** Independent verification pass
**Verdict:** Agent 1's core conclusions are confirmed with corrections. **NO-GO.**

---

## 1. How This Verification Was Performed

A genuinely separate AI agent process could not be launched in this environment. Per the audit instructions, this is stated explicitly rather than pretending one was used. The independent pass was instead performed with **different tools and strategies** from Agent 1's primary evidence, and every important PASS claim was challenged:

1. **Independent cryptographic implementation:** HMAC webhook behavior was re-verified with PowerShell/.NET `HMACSHA256` instead of the Node harness, including a valid signature, an exact replay, a tampered body with the old signature, and a wrong secret.
2. **Repeated emulator runs:** the full Firestore emulator suite was executed multiple times (pre-fix and post-fix) rather than trusting a single run. This is what exposed the concurrency flakiness.
3. **Fresh-process API re-runs:** the API harness was re-executed against a newly started server to eliminate in-memory state from earlier runs.
4. **Browser re-runs:** the Playwright suite was re-run after each UI fix, with viewport-specific assertions corrected.
5. **Adversarial source review:** rules, transaction code, server endpoints, and all PASS assertions were reviewed for tests that could pass without proving the requirement.

## 2. PASS Claims Challenged

| Claim | Challenge | Resolution |
|---|---|---|
| "20 concurrent submissions pass" (initial emulator run) | Re-ran the same workload; 15/20 transactions were rejected with `FAILED_PRECONDITION` and only 5 leads were created | **Agent 1's initial PASS was not supported.** The failure is nondeterministic. A retry wrapper was added; two subsequent runs (20 and 50 concurrent) passed. Final verdict: PASS only after the fix, with residual risk noted. |
| "Valid HMAC webhook accepted" (WH-6 FAIL in the second API run) | The event ID had already been consumed by the previous harness process, so the FAIL was a test artifact, not a product defect | Re-ran in a fresh process: accepted. Separately proved that a replay **after restart** is processed again, which is a real defect. |
| "SSE anonymous access" (RT-4 harness PASS) | The harness assertion checked that a leak occurred; PASS therefore meant the defect was reproduced | Requirement-level verdict: **FAIL** (SSE is unauthenticated). The harness status is not a requirements PASS. |
| "SSE PII leak" (RT-5 harness PASS initially) | Same semantics: PASS meant the mobile number was observed in the broadcast | Requirement-level verdict: **FAIL**, then fixed to a hashed reference and re-verified as PASS. |
| "Re-seed preserves quota" (DB-B7) | The first harness PASS asserted that the bypass existed | Requirement-level verdict was **FAIL**; after the fix the harness asserts correct behavior and passes. |
| "Public lead stays pending" (DB-A15 PASS) | The assertion verifies a defect rather than a requirement | Requirement-level verdict: **NOT IMPLEMENTED** (automatic distribution). |
| "Desktop nav at 768px" (UI-N768 FAIL after the nav fix) | The assertion assumed a `md` breakpoint | The nav intentionally moved to `lg`; at 768px the hamburger menu was verified instead. Test assertion invalid, not a product defect. |

## 3. Disagreements With Agent 1

| Topic | Agent 1 (initial) | Agent 2 | Final Determination |
|---|---|---|---|
| Concurrency safety | PASS on one run | FAIL on an independent run | FAIL pre-fix; PASS post-fix (retry added), verified twice |
| Webhook idempotency | In-process duplicate handling works | Restart replay is processed again | PASS in-process, **FAIL durable** |
| SSE privacy | Comment claims no PII broadcast | Mobile number was inside `leadId` | **FAIL** confirmed; fixed |
| 768px layout | Overflow defect | Confirmed, then fixed; nav assertion corrected | PASS after fix |
| Quota reset | Seed may reset counters | Confirmed quota bypass | **FAIL** confirmed; fixed |

## 4. Tests Independently Repeated

- HMAC-SHA256 verification with a second crypto implementation: valid → `200 processed`; replay → `200 duplicate`; tampered body → `401`; wrong secret → `401`.
- Webhook replay across a server restart: second delivery of the same `eventId` → `200 processed` (not duplicate).
- Full emulator suite: seeding, rotation sequence, duplicate prevention, quota cap, 20/50 concurrency, 18 rules tests.
- Playwright at 8 viewports, mobile menu, validation, and route gates.
- API burst workloads of 1/10/20/50/100 simultaneous requests.

## 5. Additional Findings From This Pass

- The concurrency PASS was evidence of flakiness, not safety; the retry fix is necessary and was independently verified.
- The SSE event payload contained the customer mobile number and was delivered to unauthenticated clients.
- The `RBAC` rules are sound in the tested cases, but real Google OAuth sessions, session expiry, and cookie flags remain unverified (BLOCKED).
- Provider owner linking has no UI, so even a correct provider portal cannot be provisioned through the product itself.
- The admin overview statistics are computed from at most 50 documents, so they are not reliable totals.

## 6. Final Verification Verdict

- Allocation rules, mandatory providers, rotation, quota enforcement, duplicate prevention, and Firestore rules: **independently confirmed**.
- Concurrency: **confirmed safe only after the retry fix**; the original claim was unsupported.
- Payment activation, durable idempotency, notification delivery, automatic public allocation: **not implemented**, independently confirmed.
- Overall: **NO-GO.** The evidence supports a functional core allocation prototype, not a production-ready platform.

Disagreements that could not be fully resolved (real OAuth sessions, payment gateway behavior, multi-session real-time) are recorded as **BLOCKED** in `PROWIDER_TEST_CASES.csv` rather than being converted into PASS.
