# PROWIDER — Independent AI Verification (Agent 2)

**Date:** 2026-12-22
**Role:** Independent verification pass
**Verdict:** Core claims independently confirmed. **NO-GO pending external verification.**

---

## 1. Method

A separate AI agent process could not be launched in this environment, so this is a separately documented independent pass using different strategies, not a second agent. It did not trust Agent 1's PASS claims:

1. **Different crypto implementation:** HMAC webhooks were re-checked with PowerShell/.NET `HMACSHA256` (valid signature → 200; exact replay → duplicate; tampered body → 401; wrong secret → 401).
2. **Repeated emulator runs:** the Firestore suites were executed multiple times. This exposed the original concurrency flakiness.
3. **Fresh-process runs:** the API/server suites were re-run against newly started server processes, eliminating in-memory state.
4. **Adversarial review of harness semantics:** PASS assertions that actually reproduced a defect were re-classified.
5. **Independent evidence checks:** database counts were compared with assignment totals and quota documents, and production fail-fast was verified by starting the server without a webhook secret.

## 2. PASS Claims Challenged and Resolved

| Claim | Challenge | Resolution |
|---|---|---|
| "20 concurrent allocations pass" (initial) | Independent run rejected 15/20 transactions | **Not supported pre-fix.** Retry/backoff and per-service serialization added; 20 and 50 concurrent now pass repeatedly. |
| "Valid HMAC webhook accepted" (one run FAILed) | Event ID had been consumed by a prior harness process | Test artifact, not a product bug. Re-run in a fresh process passed. Replay after restart is a real defect and was fixed with durable event storage. |
| SSE anonymous access (harness PASS) | The assertion checked that a leak occurred | Requirement verdict was **FAIL**; SSE now requires an ID token and events are role-scoped. |
| SSE PII (harness PASS) | PASS meant the mobile number was observed | Requirement verdict was **FAIL**; payload now carries only a hashed reference. |
| Re-seed preserves quota (DB-B7 PASS) | The first assertion verified the bypass existed | Requirement verdict was **FAIL**; fixed and regression-tested. |
| Public lead stays pending (DB-A15 PASS) | The assertion verified a defect | Requirement verdict was **NOT IMPLEMENTED**; automatic allocation was implemented and verified. |
| Desktop nav at 768px (FAIL after fix) | Assertion assumed a `md` breakpoint | Invalid assertion; the breakpoint is now `lg` and the mobile menu was verified at 768px. |

## 3. Independent Findings

- The concurrency defect was real and nondeterministic; a single green run was not sufficient evidence.
- Firestore transactions must complete all reads before writes. This was found independently in three server paths (allocation, payment processing, replacement). All were re-ordered and re-tested.
- The per-service allocation lock removes write contention within one server instance; multi-instance deployments still rely on transaction retries (tested).
- Webhook idempotency is now durable: replay after a server restart returns `duplicate`.
- A signed webhook for an unknown payment is rejected with 404; provider/amount mismatches are rejected with 400.
- SMTP failure is recorded with `lastError`; a later retry delivers successfully.
- Provider direct writes to assignments are denied by rules; status changes are server-mediated, and optional rejection creates a replacement assignment.
- Production startup now fails closed when `PAYMENT_WEBHOOK_SECRET` is missing.

## 4. Disagreements With Agent 1

| Topic | Agent 1 (initial) | Agent 2 | Final |
|---|---|---|---|
| Concurrency | PASS on one run | FAIL on an independent run | PASS only after fix; verified twice |
| Webhook idempotency | In-process duplicate handling | Restart replay processed again | Fixed with durable events |
| SSE privacy/auth | Comment claimed no PII broadcast | Mobile number was broadcast to anonymous listeners | Fixed |
| Quota reset on seed | Not flagged | Confirmed bypass | Fixed |
| Admin statistics | Displayed from `limit(50)` | Not reliable totals | Replaced with aggregate metrics |

## 5. Unresolved (BLOCKED)

- Real Google OAuth sign-in for admin/provider, session expiry, and cookie flags.
- Authenticated multi-session browser real-time behavior.
- Live deployment, Firestore rules deployment to a real project, and backup/recovery verification.
- External payment gateway integration.
- Production SMTP credential delivery.

## 6. Final Verification Verdict

All executed claims are independently confirmed against the final code: allocation, mandatory rules, rotation, quota, duplicate prevention, rules isolation, durable payments/idempotency, subscription activation and expiry, provider linking, SMTP notifications with retry, SSE authentication/scoping, rate limiting, and 20/50 concurrency.

The remaining BLOCKED/NOT IMPLEMENTED/UNVERIFIED items are external-resource or requirement-deviation items, not hidden failures. The application layer is release-candidate; overall production status remains **NO-GO** until those items are verified.
