# PROWIDER — Complete Application QA Report

**Date:** 2026-12-22
**Auditor:** Agent 1 (primary application testing)
**Application root:** `D:\PROWIDER`
**Environment:** Windows, Node 24.11.0, npm 11.19.1, Chrome (Playwright-core), Firestore emulator, portable JDK 21
**Verdict:** **NO-GO for production** (see `PROWIDER_PRODUCTION_READINESS.md`)

---

## 1. Executive Summary

PROWIDER is a React 19 + Vite 8 + Tailwind v4 single-page application backed by Firebase Authentication and Firestore, with an Express server that validates lead intake, exposes SSE reconciliation signals, and verifies HMAC-signed payment webhooks. Allocation, quota accounting, rotation, duplicate prevention, and assignment storage run as Firestore client transactions from the browser, not on the server.

The application was tested at four levels:

1. Static/architecture inspection of every source, rule, schema, and configuration file.
2. Automated checks: TypeScript (`tsc --noEmit`), the existing unit suite, and the Vite production build.
3. Live HTTP/API testing against the Express server (validation, HMAC webhooks, replay, SSE, bursts).
4. Database-level integration testing of the **real, unmodified** `firestoreService.ts` allocation code against the Firestore emulator, plus 18 adversarial Firestore-rules tests, quota/concurrency workloads, and Playwright browser tests across 8 viewports.

Headline results:

- **166 documented test cases: 110 PASS, 11 FAIL, 12 BLOCKED, 27 NOT IMPLEMENTED, 6 UNVERIFIED → 90.9% pass rate over executed PASS/FAIL cases.**
- The core allocation engine is correct under test: exactly 3 unique providers per lead, mandatory-provider rules respected, persistent fair rotation, quota capped at 10, duplicate mobile+service blocked at the document-ID level, and no overflow or lost leads under 20 and 50 concurrent submissions (after a concurrency fix described below).
- The most serious gaps are product-level, not test-level: **public customer leads are never automatically allocated**, **payment webhooks do not activate subscriptions or reset quotas and are not durably idempotent**, **provider accounts cannot be linked to provider records through any UI**, and **no real notification delivery exists**.
- Seven defects were found and fixed during the audit (oversized-body 500, missing security headers, PII in SSE/logs, quota reset on re-seed, 768px overflow, transaction failures under concurrency, city allowlist missing in rules). Each fix was regression-tested.
- No test wrote to the production Firebase project. All database tests ran against the Firestore emulator. The one browser test that reached the persistence path had its Firestore network requests intercepted and aborted.

---

## 2. Architecture Discovered

| Layer | Actual implementation |
|---|---|
| Frontend | React 19.0.1, Vite 8.4.5, Tailwind CSS 4, TypeScript 7, lucide-react icons |
| Backend | Express 4 (`server.ts`), Zod validation, raw-body HMAC webhooks, SSE, Vite middleware in dev / static `dist` in production |
| Database | **Firebase Firestore** (not PostgreSQL), configured by `firebase-applet-config.json`; schema documented in `firebase-blueprint.json` |
| Auth | Firebase Google OAuth; admin = verified `pooja4thacc@gmail.com` or an `/admins/{uid}` record; providers/customers via Firestore rules |
| Authorization | `firestore.rules` (default-deny, field allowlists, `request.time` timestamps, owner-scoped assignments) |
| Allocation | Browser-side `runTransaction()` in `src/services/firestoreService.ts` |
| Quota | `monthlyQuotas/{providerId}_{YYYY-MM}`, incremented atomically in the allocation transaction |
| Rotation | `rotationState/{serviceId}` round-robin index, persisted in Firestore |
| Real-time | Firestore `onSnapshot` in admin/provider UIs; unauthenticated SSE at `/api/events` |
| Payments | `POST /api/subscribe` returns a synthetic pending payment; `POST /api/webhook/payment-success` and `payment-failure` verify HMAC-SHA256 |
| Notifications | `notifications` documents written in the allocation transaction; no delivery worker |
| Tests | `tests/audit-logic.test.ts` (manual harness, 13 tests); no `test` script in `package.json` |

### Routes

- `/` landing page (hero, features, how-it-works, roles, request form)
- `/request-service` (not a real route: `viewFromPath` falls back to landing; the form is the `#request-service` anchor)
- `/admin`, `/admin/dashboard` → `AdminConsole`
- `/test-tools` → `AdminConsole` (test-tools tab)
- `/provider`, `/provider/dashboard` → `ProviderPortal`
- any unknown path → landing shell

### API endpoints

`GET /api/health`, `GET /api/events` (SSE), `POST /api/leads`, `POST /api/subscribe`, `POST /api/webhook/payment-success`, `POST /api/webhook/payment-failure`, JSON 404 for other `/api/*`.

### Firestore collections

`users`, `admins`, `services`, `providers`, `leads`, `assignments`, `monthlyQuotas`, `rotationState`, `payments`, `webhookEvents`, `notifications`, `auditLogs`.

---

## 3. Requirements Checklist

| Requirement | Result |
|---|---|
| 3 services / 8 providers / quota 10 | PASS (configured and seeded) |
| Provider eligibility matches specification | **FAIL** — Provider 8 is in the Service 3 optional pool, while the specification table says Provider 8 is not Service 3 eligible (`src/data/platformData.ts:79`) |
| Customer submission with required fields | PASS (validation tested at API, form, and rules levels) |
| Customers cannot choose providers | PASS |
| Duplicate mobile+service rule at DB level | PASS (deterministic `mobile_serviceId` document ID) |
| Exactly 3 unique providers per allocated lead | PASS |
| Mandatory provider rules (S1 p1; S2 p5; S3 p1+p4) | PASS |
| Persistent fair rotation | PASS |
| Inactive / wrong-service / city / quota exclusion | PASS for city and quota; inactive/subscription paths code-verified |
| Pending allocation when mandatory unavailable | PASS (reason recorded, no silent substitution) |
| Automatic distribution of public leads | **NOT IMPLEMENTED** |
| Monthly quota enforcement | PASS (atomic, exactly 10, 11th blocked) |
| Subscription renewal / failed payment / quota reset | **NOT IMPLEMENTED** |
| Admin dashboard complete | **PARTIAL** (core live panels exist; analytics, revenue, pagination, sorting, date range, lead detail, export, subscription management, provider-owner linking absent) |
| Provider dashboard complete | **PARTIAL** (assigned leads and accept/reject/complete; no quota display, search, filters, pagination) |
| Authentication (admin/provider/customer) | PARTIAL (rules verified; Google OAuth flows BLOCKED in this environment) |
| Payment webhooks and activation | **NOT IMPLEMENTED** (verification only; no persistence/activation) |
| Real-time updates | PARTIAL (Firestore live sync; SSE unauthenticated) |
| Notifications and retry | **NOT IMPLEMENTED** (queue documents only; retry flips status) |
| PostgreSQL database | **NOT IMPLEMENTED** (Firestore used instead) |

---

## 4. Test Execution Summary

### 4.1 Automated checks

| Check | Command | Result |
|---|---|---|
| TypeScript | `npm run lint` (`tsc --noEmit`) | PASS, exit 0 |
| Unit suite | `npx tsx tests/audit-logic.test.ts` | PASS, 13/13 |
| Production build | `npm run build` | PASS (887 kB JS chunk warning) |
| Dependency audit | `npm audit` | PASS, 0 vulnerabilities |
| Design scan | emoji/gradient regex over app source | PASS, 0 emojis, 0 gradients |
| Secret scan | regex over 30 source files | PASS, only the public Firebase web config key |

### 4.2 API suite (58 checks)

Validation: 18/18 cases correct (valid, +91, 12-digit prefix, missing/empty/boundary fields, bad city, bad service, malformed JSON, oversized body). HMAC: valid signature accepted; missing, malformed, wrong-secret, and tampered-body signatures rejected; duplicate event in the same process returns `duplicate: true`. Remaining API failures: no rate limiting (lead and webhook), no CSP, unauthenticated SSE. Replay after a process restart is processed again (idempotency is an in-memory `Set`).

### 4.3 Database/allocation suite (Firestore emulator, 56 checks)

Final run 56/56 after fixes. Verified: seeding; exact rotation sequence `[p1,p2,p3] → [p1,p4,p2] → [p1,p3,p4]`; each optional provider appears twice over three leads; duplicate blocking; same mobile with a different service allowed; quota 10/10 with the 11th lead pending; no overflow at 20 and 50 concurrent transactions; 30 assignments for 10 allocated leads with 3 unique providers each; all 18 rules tests. Public leads remained pending with zero assignments after 2 seconds.

### 4.4 UI suite (Playwright, Chrome, 47 checks)

46/47 passed across 1920/1440/1280/1024/768/430/390/360 px: no horizontal overflow, header/mobile menu/Escape behavior, service dropdown, nav anchor scrolling, client validation (with zero Firestore calls on invalid input), route gates, unknown route, and no uncaught page errors. The remaining failure: a valid submission with the network unavailable leaves the button stuck at “Submitting…” with no error after 6 seconds.

---

## 5. Business Logic Results

### 5.1 Allocation

Correct for the tested paths. The transaction re-reads service rules, rotation, providers, and quotas, so mandatory, city, active, subscription, and quota checks are applied atomically. When any mandatory provider is ineligible the lead is stored as `pending_allocation` with an empty provider list and a reason. No partial assignment is ever presented as complete.

Key gap: allocation is only invoked from `RequestServiceSection` when an administrator is signed in. Public customers create pending leads and nothing processes them. There is no server worker, scheduled job, or admin queue action to allocate pending leads.

### 5.2 Quota

Exactly 10 assignments per provider per UTC month; the 11th lead is pending. Quota and rotation are in the same transaction as assignments. Dashboard quota values are read from the same quota documents and matched the assignment count in the emulator. Subscription-driven quota reset is absent, and providers have no subscription expiry date.

### 5.3 Authentication and authorization

Rules are strong and were tested adversarially: default deny, anonymous  services read only, no lead/provider/assignment listing for non-admins, provider owner-only assignment access, quota tampering denied, unverified admin email denied, self-assigned admin role denied, audit logs append-only. Interactive Google sign-in could not be automated, so real admin/provider sessions, session expiry, and cookie flags are BLOCKED.

### 5.4 Payments and webhooks

HMAC-SHA256 over the raw body with constant-time comparison is correctly implemented. However: payments are not stored; the webhook does not look up a payment; any correctly signed `providerId` is accepted; success does not activate a subscription or reset a quota; failed payments are only logged; idempotency is lost on restart; and there is no payment gateway. The `payments` and `webhookEvents` collections defined in the blueprint/rules are unused by the server.

### 5.5 Real-time

SSE and Firestore live queries both work mechanically. The SSE endpoint has no authentication and previously broadcast the customer mobile number (via `leadId`) to any listener; that PII leak was fixed to a hashed lead reference. SSE broadcasts payment-verified events for arbitrary signed payloads. Authenticated multi-session UI updates are BLOCKED.

### 5.6 Notifications

Notification documents are queued in the allocation transaction, but no delivery transport or worker exists. The admin “Retry” action only sets status `sent` and increments attempts; it sends nothing. There is no failed-delivery recording beyond an empty field.

### 5.7 Concurrency and stress

| Workload | Result |
|---|---|
| 20 concurrent allocations, pre-fix | **FAIL** — 15/20 rejected with `FAILED_PRECONDITION` version conflicts |
| 20 concurrent allocations, post-fix | PASS — 20/20 resolved, 10 allocated, 10 pending, no overflow, no lost leads |
| 50 concurrent allocations, post-fix | PASS — 50/50 resolved, p5 capped at 10, 30 assignments, 50 leads |
| 100 simultaneous `POST /api/leads` | PASS at HTTP level (no persistence on that endpoint) |

The pre-fix failure is a genuine lost-lead risk. A bounded retry/backoff wrapper around `runTransaction` was added and verified twice.

### 5.8 Security

Fixed during the audit: PII in SSE and logs, missing X-Frame-Options/HSTS/Permissions-Policy, premature 500 on oversized bodies, city allowlist missing from rules. Open: no rate limiting on any endpoint, no CSP, unauthenticated SSE, ephemeral webhook secret when the environment variable is absent, and non-durable webhook idempotency. No SQL injection surface exists (no SQL database). No unsafe DOM sinks exist in app source. Dependencies have zero known vulnerabilities.

### 5.9 Responsive UI and design

All eight required widths render without horizontal overflow after the 768px navigation fix. The visual identity is consistent: monochrome Lucide icons, no emojis, no gradients, restrained cards. Admin/provider authenticated screens could not be visually tested.

---

## 6. Defects Found and Fixed

| ID | Defect | Severity | Evidence | Fix | Regression |
|---|---|---|---|---|---|
| F-1 | Oversized request body returned 500 instead of 413 | Low | `api-test-results2.json` API-L20 | Map `entity.too.large` to 413 | `api-test-results3.json` API-L20 PASS |
| F-2 | Missing X-Frame-Options, HSTS, Permissions-Policy | Medium | SEC-H4/H5 pre-fix | Added headers in `server.ts` | SEC-H4/H5 PASS |
| F-3 | Mobile number leaked in SSE events and JSON logs | High | `server2.out.log`; RT-5 pre-fix | Hashed lead reference; logs no longer contain mobile | RT-5 final run: no PII |
| F-4 | Re-seeding reset quotas and rotation while assignments persisted (quota bypass) | High | `db-run2.log` DB-B7 | Seed only creates missing documents | `db-run4.log` DB-B7 PASS |
| F-5 | Header overflow at 768px | Medium | UI-R768 pre-fix | Desktop nav breakpoint moved to `lg` | UI-R768 PASS |
| F-6 | Concurrent transactions failed and lost leads | High | `db-run2.log` DB-C1 | `runTransactionWithRetry` with exponential backoff | DB-C1/C9 PASS twice |
| F-7 | Firestore rules accepted unsupported city values | Medium | `db-run2.log` RULE-16 | City allowlist added to `isValidLead` | `db-run4.log` RULE-16 PASS |

## 7. Open Defects (FAIL)

| ID | Issue | Severity |
|---|---|---|
| TC-137 | Signed webhook replayed after restart is processed again (in-memory idempotency) | High |
| TC-138 | Signed webhook for an unknown payment/provider is accepted | High |
| TC-145 | Webhook secret silently falls back to an ephemeral random value in production | Medium |
| TC-153 | SSE stream is unauthenticated; any client receives lead/payment events | High |
| TC-176 | No Content-Security-Policy header | Medium |
| TC-177 | No rate limiting on `/api/leads` (100/100 accepted) | High |
| TC-178 | No rate limiting on webhook endpoints (30/30 accepted) | Medium |
| TC-208 | Valid submit with network failure stays “Submitting…” with no error | Medium |
| TC-101 | Admin overview counts come from a `limit(50)` query, not aggregates | Medium |
| TC-225 | Production starts without `PAYMENT_WEBHOOK_SECRET` | Medium |
| TC-241 | Provider 8 configured for Service 3 despite the specification table | Medium |

Additional NOT IMPLEMENTED items are listed in the CSV (27) and in the production readiness report, including automatic public allocation, payment persistence/activation/quota reset, provider owner linking, notification delivery/retry, rejection replacement, subscription expiry, and admin/provider dashboard features.

---

## 8. Evidence Index

All artifacts are under `.test-artifacts/` (now git-ignored):

- `api-test-results3.json` — final API harness (58 checks)
- `db-run2.log` — pre-fix emulator run showing concurrency/quota/rule defects
- `db-run4.log` — final emulator run (56/56)
- `ui-out4.txt` — final Playwright run (47 checks)
- `npm-audit.json`, `secret-scan.mjs`
- Test harnesses: `api-test.mjs`, `db-integration.mjs`, `ui-test.mjs`, `firebase-emulator.ts`, `vite-emulator.config.ts`
- Server logs: `server2.out.log` (PII evidence), `server3.out.log`

Test tooling was installed with `--no-save --no-package-lock`; the application's `package.json` was not changed.

## 9. Production Readiness Assessment

The allocation, quota, duplicate-prevention, and rules layers are solid and evidence-backed. The platform is nevertheless **not production-ready**: public leads are not distributed automatically, payments never activate anything, providers cannot be linked to accounts, notifications are not delivered, and the SSE/rate-limiting/idempotency hardening items remain. Full details and the go/no-go decision are in `PROWIDER_PRODUCTION_READINESS.md`.
