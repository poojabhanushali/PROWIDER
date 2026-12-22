# PROWIDER — Production Readiness Assessment (Post-Fix)

**Date:** 2026-12-22
**Decision:** **NO-GO for production** (application layer is release-candidate and ready for staging UAT)
**Test basis:** 166 cases — 141 PASS, 0 FAIL, 18 BLOCKED, 2 NOT IMPLEMENTED, 5 UNVERIFIED.

---

## 1. Readiness Scorecard

| Area | State |
|---|---|
| Build, types, unit tests | Ready (`vite build`, `tsc`, 13/13) |
| Dependencies | Ready (0 known vulnerabilities) |
| Allocation and rotation | Ready (server worker, shared rules, 20/50 concurrency) |
| Quota enforcement | Ready (exactly 10, no overflow, reset on verified payment) |
| Duplicate prevention | Ready at database level |
| Firestore security rules | Ready for tested cases (18/18) |
| Provider isolation | Ready (owner-scoped rules; server-mediated updates) |
| Payment lifecycle | Ready in code and emulator (durable events, activation, quota reset); external gateway NOT IMPLEMENTED |
| Provider account linking | Ready (admin API + console UI) |
| Email notifications | Ready (SMTP worker, failure tracking, retry); production SMTP credentials required |
| Subscription expiry | Ready (field, enforcement, sweep) |
| SSE and rate limiting | Ready (authenticated, role-scoped, throttled) |
| Admin / provider dashboards | Implemented; interactive OAuth UAT BLOCKED |
| Real-time multi-session | Transport verified; browser UAT BLOCKED |
| Deployment / backups | **BLOCKED** (no credentials or infrastructure access) |

## 2. Remaining Blockers

### External verification blockers (cannot be completed in this environment)

1. **Interactive Google OAuth UAT.** Admin and provider sign-in, session expiry, cookie flags, and the authenticated dashboards require a real browser identity flow.
2. **Live deployment and Firestore rules deployment.** No project credentials or deployment access were provided.
3. **Backup and recovery verification.** Cloud-managed backup configuration is not accessible here.
4. **Multi-session real-time UAT.** Requires two authenticated browser sessions.
5. **Production SMTP delivery.** The worker is verified against a real SMTP server locally; production credentials are external.
6. **External payment gateway.** The signed-webhook contract is implemented, but no gateway integration or sandbox credentials exist.

### Requirement deviations

7. **PostgreSQL.** The application uses Firestore. If PostgreSQL is a hard requirement, this needs an architectural migration.
8. **Payment gateway.** If real payment collection is required, integrate and verify a gateway/sandbox.

### Unverified edge cases

9. Public duplicate error classification, calendar-month boundary behavior, provider-portal live updates in an authenticated browser, concurrent duplicate webhooks, and duplicate email sends on retry.

## 3. Required Environment Configuration

| Variable / setting | Required | Notes |
|---|---|---|
| `PAYMENT_WEBHOOK_SECRET` | Yes | Production refuses to start without it |
| Firebase Admin credentials (`GOOGLE_APPLICATION_CREDENTIALS` or workload identity) | Yes | Production preflight checks Firestore connectivity and exits on failure |
| `GCLOUD_PROJECT` | Yes | Firebase project ID |
| Firebase web config | Yes | Public client config (already present) |
| Google OAuth authorized domains/providers | Yes | Must include the deployment domain |
| Admin identity (`/admins/{uid}` or verified bootstrapped admin email) | Yes | |
| Provider `ownerUid` links | Yes | Now creatable from the admin console |
| SMTP host/port/user/pass/from | Yes for notifications | Unset SMTP marks jobs failed, never faked as sent |
| `SUBSCRIPTION_DAYS` | Optional | Default 30 |
| Rate-limit variables | Optional | Defaults: leads 60/min, subscribe 10/min, webhook 120/min, events 30/min, admin 120/min |
| `GEMINI_API_KEY`, `APP_URL` | No | Declared but unused by the current code |

## 4. Deployment Checklist

- [x] Server-side automatic allocation worker with reconciliation
- [x] Durable payment and webhook records, idempotency across restart
- [x] Subscription activation, extension, expiry, and quota reset
- [x] Provider-owner linking API and admin UI
- [x] SMTP notification worker with failure tracking and retry
- [x] SSE authentication and role-scoped events
- [x] Rate limiting on public and privileged endpoints
- [x] CSP, X-Frame-Options, HSTS, Permissions-Policy, nosniff
- [x] Webhook secret fail-fast in production
- [x] 20 and 50 concurrent submission verification
- [x] Admin aggregate metrics
- [ ] Real browser OAuth UAT for admin and provider
- [ ] Deploy Firestore rules and indexes to a staging project
- [ ] Verify backup/restore procedure
- [ ] Configure production SMTP credentials and send a live test email
- [ ] Integrate a payment gateway sandbox (if required)
- [ ] Decide on the PostgreSQL requirement
- [ ] Multi-session real-time UAT
- [ ] Load/soak test in staging
- [ ] Re-run this audit against the deployed staging build

## 5. Go / No-Go Decision

**NO-GO for production.**

There are no remaining FAIL cases in the application test matrix, and the core product behavior is now implemented and independently verified. The decision is NO-GO solely because deployment, backup, real OAuth sessions, multi-session real-time behavior, and (if required) an external payment gateway and PostgreSQL architecture cannot be verified with the resources available here. Once those staging checks are performed and pass, the application layer is a credible GO candidate.
