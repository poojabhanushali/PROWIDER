# PROWIDER — Complete Application QA Report (Post-Fix)

**Date:** 2026-12-22
**Auditor:** Agent 1 (primary application testing)
**Application root:** `D:\PROWIDER`
**Environment:** Windows, Node 24.11.0, npm 11.19.1, Chrome via Playwright-core, Firestore + Auth emulators with JDK 21
**Final tally:** **166 cases — 141 PASS, 0 FAIL, 18 BLOCKED, 2 NOT IMPLEMENTED, 5 UNVERIFIED (100% of executed PASS/FAIL cases)**
**Production decision:** **NO-GO pending external verification** (application layer is release-candidate; see `PROWIDER_PRODUCTION_READINESS.md`)

---

## 1. Executive Summary

PROWIDER is a React 19 + Vite 8 + Tailwind v4 SPA backed by Firebase Authentication and Firestore. The Express server (`server.ts`) now also runs Firebase Admin SDK services: automatic lead allocation, reconciliation, payment/webhook processing, provider-account linking, subscription expiry, and provider email notifications.

This audit originally found a functional allocation prototype with major missing backend/product layers. Every failure was either fixed and re-tested or is now explicitly BLOCKED/NOT IMPLEMENTED/UNVERIFIED with a reason. Highlights:

- **Automatic distribution:** public enquiries are now allocated server-side to exactly three eligible providers, with mandatory-provider rules, fair rotation, quota caps, per-service serialization, retry, and a reconciliation sweep for pending leads.
- **Payments:** pending payments are persisted, webhook events are durably idempotent (replay survives restart), signed events are correlated to a real payment/provider, a verified success activates and extends the subscription, and resets the quota. Unknown payments and mismatches are rejected.
- **Provider linking:** an admin API links a Google account to a provider record and updates the user profile.
- **Notifications:** a durable queue is delivered over SMTP with attempt counting, `lastError` recording, backoff, and retry.
- **Expiry, SSE auth, rate limiting, CSP, Provider 8 eligibility, offline submit, and admin aggregate metrics** are implemented.
- **Verification:** unit 13/13, Firestore emulator suite 56/56, server integration suite 60/60 (including 20 and 50 simultaneous submissions, restart replay, real SMTP, provider replacement), Playwright UI 47/47, production build and TypeScript clean, 0 dependency vulnerabilities.

The remaining 25 non-PASS entries require external resources or are documented deviations: interactive Google OAuth sessions (BLOCKED), live deployment/backups (BLOCKED), multi-session browser real-time UAT (BLOCKED), the PostgreSQL requirement (NOT IMPLEMENTED — Firestore is used), an external payment gateway (NOT IMPLEMENTED), and five UNVERIFIED edge cases.

No database test touched the production Firebase project: all database and server tests ran against Firestore/Auth emulators. The browser test that reached the persistence path had its Firestore requests intercepted and aborted.

---

## 2. Architecture Discovered

| Layer | Implementation |
|---|---|
| Frontend | React 19, Vite 8, Tailwind 4, TypeScript, lucide-react |
| Backend | Express 4 (`server.ts`) + Firebase Admin SDK modules under `server/` |
| Database | Firebase Firestore (documented deviation from the PostgreSQL requirement) |
| Auth | Firebase Google OAuth; verified admin email or `/admins/{uid}`; provider resolution via `providers.ownerUid` |
| Authorization | `firestore.rules`: default deny, allowlists, `request.time`, owner-scoped reads, server-mediated assignment updates |
| Allocation | `server/allocation.ts` (Admin SDK transaction) + client transaction for admin submissions, sharing `src/domain/allocationDecision.ts` rules |
| Quota | `monthlyQuotas/{providerId}_{YYYY-MM}`, atomic increments, reset on verified payment |
| Rotation | `rotationState/{serviceId}`, persistent round-robin |
| Payments | `POST /api/subscribe` (authenticated) → persisted pending payment; HMAC webhooks → durable `webhookEvents`, payment correlation, subscription activation, quota reset |
| Real-time | Firestore `onSnapshot`; authenticated, role-scoped SSE at `/api/events` |
| Notifications | `notifications` queue + SMTP worker (`server/notifications.ts`) |
| Background jobs | Reconciliation (60s), notifications (30s), expiry sweep (5min) |

### Routes

`/` landing, `/admin`, `/admin/dashboard`, `/test-tools` (admin console), `/provider`, `/provider/dashboard` (provider portal). `/request-service` resolves to the landing view; the form is the `#request-service` anchor.

### API

`GET /api/health`, `GET /api/events` (authenticated SSE), `POST /api/leads`, `POST /api/subscribe` (authenticated), `POST /api/webhook/payment-success`, `POST /api/webhook/payment-failure`, `GET /api/admin/metrics`, `POST /api/admin/link-provider`, `POST /api/admin/extend-subscription`, `POST /api/admin/reconcile`, `POST /api/admin/process-notifications`, `POST /api/admin/expire-subscriptions`, `GET /api/provider/summary`, `POST /api/assignments/:assignmentId/status`.

### Collections

`users`, `admins`, `services`, `providers`, `leads`, `assignments`, `monthlyQuotas`, `rotationState`, `payments`, `webhookEvents`, `notifications`, `auditLogs`.

---

## 3. Requirements Checklist

| Requirement | Result |
|---|---|
| 3 services / 8 providers / quota 10 | PASS |
| Provider eligibility per specification | PASS after removing Provider 8 from Service 3 |
| Customer submission and validation | PASS (API, form, rules) |
| Customers cannot choose providers | PASS |
| Duplicate mobile+service at DB level | PASS |
| Exactly 3 unique providers | PASS |
| Mandatory provider rules | PASS |
| Persistent fair rotation | PASS |
| Inactive / wrong-service / city / quota / expired exclusion | PASS |
| Pending allocation with reason | PASS |
| Automatic public distribution | PASS (server worker) |
| Monthly quota enforcement | PASS |
| Subscription renewal / quota reset / failed payment | PASS |
| Admin dashboard | PARTIAL (core panels, metrics, payments, linking, pagination, export implemented; interactive UAT BLOCKED) |
| Provider dashboard | PARTIAL (assigned leads, quota summary, search/filter; interactive UAT BLOCKED) |
| Authentication | PARTIAL (rules verified; Google OAuth UAT BLOCKED) |
| Payment webhook lifecycle | PASS (gateway integration NOT IMPLEMENTED) |
| Real-time | PASS at transport level; multi-session browser UAT BLOCKED |
| Notifications + retry | PASS (SMTP-tested; production SMTP credentials required) |
| Subscription expiry | PASS |
| PostgreSQL requirement | NOT IMPLEMENTED (Firestore deviation) |

---

## 4. Test Execution Summary

### 4.1 Automated checks

| Check | Result |
|---|---|
| `npm run lint` (`tsc --noEmit`) | PASS |
| `npx tsx tests/audit-logic.test.ts` | PASS 13/13 |
| `npm run build` | PASS (chunk-size warning only) |
| `npm audit` | PASS 0 vulnerabilities |
| Emoji/gradient/unsafe-DOM scan | PASS (0 in app source) |
| Secret scan (30 files) | PASS (only public Firebase web config) |

### 4.2 Firestore emulator suite (client allocation + rules) — 56/56

Seeding; rotation sequence; fair rotation; duplicate blocking; same mobile different service; quota 10/10 and 11th pending; re-seed preserves quota/rotation; 20 and 50 concurrent client allocations with no overflow or lost leads; 18 adversarial rules tests including default deny, spoofed allocation, shadow fields, oversized IDs, unverified admin, self-assigned admin, cross-provider IDOR, timestamp forgery, quota tampering, audit-log deletion, city allowlist, and server-mediated assignment updates.

### 4.3 Server integration suite (emulator-backed) — 60/60

Health; authenticated and role-scoped SSE; automatic allocation; rotation; duplicate no-op; quota exhaustion; reconciliation; authenticated subscription creation; cross-provider denial; payment persistence; signed webhook processing; payment/provider/amount mismatch rejection; durable replay idempotency after restart; failure webhook; subscription expiry and sweep; provider linking; provider summary; subscription extension; optional-rejection replacement; cross-provider update denial; SMTP delivery; failure recording; retry; 20 and 50 concurrent API submissions; rate limiting on leads and webhooks; aggregate admin metrics.

### 4.4 Browser UI (Playwright, Chrome) — 47/47

Eight viewports (1920→360), no horizontal overflow, mobile menu open/Escape, desktop navigation, service dropdown, anchor navigation, client validation with zero Firestore calls on invalid input, recoverable timeout on network failure, admin/provider/test-tools gates, unknown route, and zero uncaught page errors.

---

## 5. Defects Fixed During This Audit

| ID | Defect | Severity | Fix | Regression |
|---|---|---|---|---|
| F-1 | Oversized body returned 500 | Low | Map `entity.too.large` to 413 | API-L20 PASS |
| F-2 | Missing X-Frame-Options/HSTS/Permissions-Policy | Medium | Added headers | Header checks PASS |
| F-3 | Mobile number in SSE events and logs | High | Hashed lead reference; PII removed from logs | IT-07 PASS |
| F-4 | Re-seeding reset quotas/rotation (quota bypass) | High | Seed only missing documents | DB-B7 PASS |
| F-5 | 768px header overflow | Medium | Nav breakpoint moved to `lg` | UI-R768 PASS |
| F-6 | Concurrent transactions lost 15/20 leads | High | Retry/backoff + per-service serialization | IT-47/52 PASS |
| F-7 | Rules accepted unsupported cities | Medium | City allowlist | RULE-16 PASS |
| F-8 | Public leads never distributed | High | Admin SDK allocation worker + reconciliation | IT-08..17 PASS |
| F-9 | No payment persistence, correlation, activation, quota reset | Critical | Durable payments/events, webhook transaction | IT-21..32 PASS |
| F-10 | No provider account linking | High | Admin API + console UI | IT-35 PASS |
| F-11 | No notification delivery/retry | High | SMTP worker with failure tracking | IT-41..45 PASS |
| F-12 | No subscription expiry | High | `subscriptionExpiresAt` enforced + sweep | IT-33/34 PASS |
| F-13 | SSE unauthenticated | High | ID-token auth and role-scoped events | IT-03/05/06 PASS |
| F-14 | No rate limiting | High | Per-route limiters | IT-56/57 PASS |
| F-15 | Provider 8 ineligible for Service 3 | Medium | Removed from Service 3 pool and serviceIds | Unit tests PASS |
| F-16 | No CSP | Medium | Dev and production policies | Live header check PASS |
| F-17 | Offline submit stuck | Medium | Bounded submission timeout | UI-F8 PASS |
| F-18 | Admin stats limited to 50 docs | Medium | Server aggregate metrics | IT-58 PASS |

---

## 6. Remaining Non-PASS Items

- **BLOCKED (18):** interactive Google OAuth admin/provider sessions, session-expiry/cookie UAT, authenticated multi-session real-time, and live deployment, Firestore rules deployment, and backups. These require credentials or a browser-driven OAuth flow that cannot be automated safely here.
- **NOT IMPLEMENTED (2):** PostgreSQL database (Firestore is used) and an external payment gateway (the signed-webhook contract is implemented).
- **UNVERIFIED (5):** public duplicate error classification, calendar-month boundary behavior, provider-portal live updates in an authenticated browser, concurrent duplicate webhook deliveries, and duplicate email sends on retry.

No FAIL cases remain.

## 7. Evidence Index

- `PROWIDER_TEST_CASES.csv` — the 166-case matrix
- `.test-artifacts/server-it2.log` — final server integration run (60/60)
- `.test-artifacts/db-run5.log` — final Firestore rules/allocation run (56/56)
- `.test-artifacts/ui-out6.txt` — final Playwright run (47/47)
- `.test-artifacts/npm-audit.json`, `secret-scan.mjs`
- Harnesses: `server-integration.ts`, `db-integration.mjs`, `ui-test.mjs`, `api-test.mjs`, `firebase-emulator.ts`, `vite-emulator.config.ts`

## 8. Production Readiness

The application layer is release-candidate quality with all executed cases passing. Production launch still requires interactive OAuth UAT, a staging deployment, rules deployment, backup verification, SMTP credentials, and (if mandated) a payment gateway and PostgreSQL migration. See `PROWIDER_PRODUCTION_READINESS.md`.
