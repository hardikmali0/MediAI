# MediAI Firestore Security Specification (Phase 0 TDD)

## 1. Data Invariants
1. **Strict Patient PHI Isolation**: All documents under `/users/{userId}/private/*`, `/users/{userId}/consultations/*`, `/users/{userId}/analyses/*`, `/users/{userId}/records/*`, `/users/{userId}/medications/*`, `/users/{userId}/metrics/*`, and `/users/{userId}/appointments/*` are strictly accessible ONLY by the authenticated, email-verified user whose `request.auth.uid == userId`. Administrators do NOT have unrestricted access to private patient records.
2. **Non-PII Split Directory**: `/userDirectory/{userId}` holds only non-sensitive account state (`displayName`, `role`, `preferredLanguage`, `accountStatus`, `aiRequestCount`). Users cannot self-assign `role: "admin"` or mutate `accountStatus`.
3. **Immutable Telemetry & Audit Trails**: `/auditLogs/{logId}` and `/aiUsageEvents/{eventId}` are append-only (`update` and `delete` permanently denied). Users may only create entries attributed to their own `request.auth.uid`.
4. **Terminal State Locking**: Completed/cancelled appointments and resolved support tickets cannot be mutated by non-admin users once terminal.
5. **Temporal Integrity**: `createdAt` must equal `request.time` on creation and remain immutable on update; `updatedAt` must equal `request.time` on update.
6. **Path & Volume Guarding**: All single-document path IDs must pass `isValidId(id)` (`^[a-zA-Z0-9_\-]+$`, max 128 chars). Every string and array enforces explicit `.size()` ceilings.

## 2. The Dirty Dozen Adversarial Payloads (Must Return PERMISSION_DENIED)
1. **Self-Admin Privilege Escalation**: User creates `/userDirectory/{uid}` with `role: "admin"`.
2. **Shadow Field Injection**: User updates `/users/{uid}/private/profile` with extra ghost field `isVerifiedDoctor: true`.
3. **Cross-Patient PHI Read**: User A reads `/users/userB/records/rec1` or `/users/userB/private/profile`.
4. **Admin Overreach on Private PHI**: Admin reads `/users/userB/analyses/a1` directly without patient ownership.
5. **Unverified Email Spoofing**: Unverified account (`email_verified: false`) attempts write to `/users/{uid}/medications/m1` or impersonates admin email.
6. **Identity Spoofing on Audit Log**: User A writes `/auditLogs/log1` with `userId: "userB"`.
7. **Audit Log Tampering**: User or Admin attempts `update` or `delete` on `/auditLogs/log1`.
8. **Client Timestamp Forgery**: User creates `/users/{uid}/metrics/m1` with backdated `createdAt` instead of `request.time`.
9. **ID Poisoning**: User writes document with 500-character document ID containing spaces/slashes.
10. **Array Exhaustion**: User creates `/users/{uid}/consultations/c1` with 100 messages exceeding bounded `messages.size() <= 30`.
11. **Terminal State Bypass**: Patient modifies `/supportTickets/t1` after `status == "resolved"`.
12. **Blanket List Scraping**: Non-admin user lists `/supportTickets` or `/auditLogs` without filtering by `userId == request.auth.uid`.
