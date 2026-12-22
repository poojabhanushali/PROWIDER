# PROWIDER Firestore Security Specification (Phase 0 TDD)

## 1. Data Invariants
1. Every document ID matches `^[a-zA-Z0-9_\-]+$` and is bounded to `<= 128` characters.
2. Customers may create a validated `leads/{normalizedMobile}_{serviceId}` record strictly with `status == 'submitted'`, `allocationStatus == 'pending_allocation'`, empty `assignedProviderIds`, and `request.time` timestamps. Duplicate document creation fails atomically.
3. Customers cannot read, list, update, or delete any `leads`, `assignments`, `providers`, `monthlyQuotas`, `rotationState`, `payments`, `webhookEvents`, `notifications`, or `auditLogs`.
4. Providers can read/list only `assignments` where `resource.data.providerOwnerUid == request.auth.uid`, and can update only `assignmentStatus`, `rejectionReason`, and `updatedAt`.
5. Only verified administrators (`request.auth.token.email_verified == true` with the bootstrapped admin email, or an existing `/admins/{uid}` record) can mutate `services`, `providers`, `monthlyQuotas`, `rotationState`, `leads`, `payments`, `webhookEvents`, `notifications`, or allocate/reassign leads.
6. Audit logs are append-only (`create` by admin, never `update` or `delete`).
7. Timestamps must equal `request.time` on create and update.

## 2. Dirty Dozen Adversarial Payloads
1. **Duplicate Lead Overwrite:** Second `create` on `/leads/9876543210_service-1` -> DENIED.
2. **Pre-Allocated Spoofed Lead:** Public `create` with `allocationStatus: 'allocated'` and `assignedProviderIds: ['p1']` -> DENIED.
3. **Ghost Shadow Field on Lead:** Public `create` adding `isVerified: true` -> DENIED (`hasOnly`).
4. **Oversized ID Poisoning:** `create` at `/leads/${'a'.repeat(1500)}` -> DENIED (`isValidId`).
5. **Email Spoofing Admin:** Unverified token (`email_verified: false`) matching admin email -> DENIED.
6. **Self-Assigned Admin Role:** New user `create` on `/users/{uid}` with `role: 'admin'` -> DENIED.
7. **Cross-Provider Assignment Read (IDOR):** Provider A reading `/assignments/assign_p2` -> DENIED.
8. **Blanket Lead List Scrape:** Signed-in non-admin calling `list` on `/leads` -> DENIED.
9. **Client Timestamp Forgery:** Lead `create` with backdated `createdAt` -> DENIED (`request.time`).
10. **Invalid Mobile Format:** Lead `create` with `normalizedMobile: '98765abc'` -> DENIED (`matches`).
11. **Provider Tampering with Quota:** Provider calling `update` on `/monthlyQuotas/p1_2026-12` -> DENIED.
12. **Audit Log Deletion:** Any user calling `delete` on `/auditLogs/log_1` -> DENIED.
