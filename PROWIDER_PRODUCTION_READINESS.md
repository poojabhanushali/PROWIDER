# PROWIDER — Production Readiness Assessment

**Date:** 2026-12-22
**Decision:** **NO-GO**
**Test basis:** 166 documented cases across static analysis, API, Firestore emulator, security rules, concurrency, and Playwright UI testing (`PROWIDER_TEST_CASES.csv`).

---

## 1. Readiness Scorecard

| Area | State |
|---|---|
| Build / types / unit tests | Ready (build, `tsc`, 13/13 unit tests pass) |
| Dependencies | Ready (0 known vulnerabilities) |
| Allocation engine | Ready in tested paths (3 unique providers, mandatory rules, rotation, pending reasons) |
| Quota enforcement | Ready (exactly 10, no overflow at 20/50 concurrent transactions after retry fix) |
| Duplicate prevention | Ready at database level |
| Firestore security rules | Ready for tested cases (18/18 adversarial tests) |
| Provider isolation | Ready (owner-scoped rules verified) |
| Payments / subscription lifecycle | **Not ready** |
| Automatic public lead distribution | **Not ready** |
| Provider account provisioning | **Not ready** |
| Notifications | **Not ready** |
| Admin / provider dashboards | **Partial** |
| Operational hardening | **Not ready** (rate limiting, SSE auth, CSP, webhook secret, durable idempotency) |
| Deployment / backups | Unverified (BLOCKED) |

## 2. Critical Blockers

1. **Public customer leads are never distributed.** `POST /api/leads` only validates and broadcasts. Firestore allocation runs only when an administrator submits the form in a signed-in browser (`RequestServiceSection` → `createAndAllocateLeadAsAdmin`). There is no worker, scheduler, or admin queue action for pending leads. Emulator evidence: a public lead stayed `pending_allocation` with zero assignments.
2. **Payments never activate anything.** The verified webhook does not persist a payment, correlate the payment ID, activate a subscription, or reset a quota. `POST /api/subscribe` returns a synthetic pending payment that is never stored. The `payments` and `webhookEvents` collections are unused. No payment gateway is integrated.
3. **Provider accounts cannot be provisioned.** Assignments are visible only when a provider document has an `ownerUid` matching the signed-in user, and no admin UI exists to set `ownerUid` or link a provider. The provider portal therefore cannot receive real assignments through the product.
4. **No notification delivery.** Notification jobs are written but never sent; the retry button only flips the status to `sent`.
5. **No subscription expiry model.** Providers have a static `subscriptionStatus`; nothing expires, renews, or gates eligibility by period.

## 3. High-Priority Blockers

- Webhook idempotency is in-memory and resets on restart; a replayed signed event is processed again.
- A signed webhook for an unknown payment/provider is accepted and broadcast.
- SSE (`/api/events`) is unauthenticated and exposes operational events to any listener.
- No rate limiting on lead intake or webhook endpoints (100/100 and 30/30 requests accepted).
- Admin overview statistics are computed from a 50-document query, not aggregates.
- Provider 8 is configured as Service 3 eligible although the specification says it is not.
- Valid form submission with no network stays stuck at “Submitting…” with no error.
- `PAYMENT_WEBHOOK_SECRET` is optional: an ephemeral random secret is silently generated when it is missing.

## 4. Medium / Low Remaining Issues

- No Content-Security-Policy header (X-Frame-Options, HSTS, Permissions-Policy were added during this audit).
- Architecture uses Firestore rather than the specified PostgreSQL (real database with transactions, but a requirement deviation).
- Admin dashboard lacks pagination, sorting, date ranges, analytics/revenue, lead details, export, subscription management, and provider linking.
- Provider portal lacks remaining-quota display, search, filters, sorting, and pagination.
- Rejecting an assignment does not create a replacement assignment or update the lead status.
- `npm run clean` uses Unix `rm -rf` and fails on Windows.
- `package.json` has no `test` script.
- `@google/genai` and `GEMINI_API_KEY` are declared but unused.
- `start` runs `node server.ts` (works on Node 24 type stripping, not on older Node versions).
- Browser chunk is 888 kB (code-splitting recommended).

## 5. Required Environment Configuration

| Variable / setting | Required | Notes |
|---|---|---|
| `PAYMENT_WEBHOOK_SECRET` | Yes | Must be set; no fallback should exist in production |
| Firebase web config (`firebase-applet-config.json`) | Yes | Present; public web config, not a secret |
| Google OAuth authorized domains / providers | Yes | Must include the deployment domain |
| Admin identity (`/admins/{uid}` or bootstrapped admin email) | Yes | Verified email required |
| Provider `ownerUid` links | Yes | No UI currently; must be provisioned manually |
| Firestore rules deployment | Yes | Rules exist and are lint-clean; not deployed here |
| `GEMINI_API_KEY`, `APP_URL` | No | Declared in `.env.example` but not used by the code |

## 6. Deployment Checklist

- [ ] Implement and test a server-side or scheduled allocation worker for public/pending leads.
- [ ] Persist payments and webhook events; make idempotency durable; correlate payment → provider → quota reset.
- [ ] Integrate a sandbox payment gateway and verify signed callbacks end to end.
- [ ] Add provider-owner linking in the admin console.
- [ ] Implement notification delivery and real retry with failure recording.
- [ ] Add subscription periods, expiry, renewal, and quota reset.
- [ ] Require `PAYMENT_WEBHOOK_SECRET` at startup; fail closed if absent.
- [ ] Authenticate the SSE stream (or remove it) and rate-limit all public endpoints.
- [ ] Add a tested CSP.
- [ ] Replace 50-document dashboard counters with aggregate queries.
- [ ] Reconcile Provider 8 Service 3 eligibility with the specification.
- [ ] Add a test script and CI job; keep the unit suite and emulator suite green.
- [ ] Deploy Firestore rules and verify in a staging project.
- [ ] Configure backups, monitoring, alerting, and load testing.
- [ ] Re-run this audit after the remaining blockers are resolved.

## 7. Go / No-Go Decision

**NO-GO.**

The allocation, quota, duplicate-prevention, and rules layers are credible and tested, and the build is healthy. Production launch is blocked by missing automatic distribution, a non-functional payment lifecycle, unprovisionable provider accounts, absent notification delivery, and unauthenticated SSE without rate limiting. These are product and security blockers, not cosmetic issues.
