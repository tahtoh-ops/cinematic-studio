# Firestore Security Specification

## 1. Data Invariants
- Every document ID path variable (`userId`, `projectId`, `versionId`, `assetId`) must match `^[a-zA-Z0-9_\-]+$` and stay under 128 characters.
- No user can self-assign `OWNER` or `ADMIN` roles on `users_public` or `admins`.
- `users_private/{userId}` holds PII (`email`) and is strictly isolated to the owner or verified studio admin.
- `projects/{projectId}` requires `ownerId == request.auth.uid` on create and keeps `ownerId` and `createdAt` immutable on update.
- Subcollections (`versions`, `assets`) enforce the Master Gate by checking parent project ownership via `get(/databases/$(database)/documents/projects/$(projectId)).data.ownerId == request.auth.uid`.
- Every `allow list` rule evaluates `resource.data.ownerId == request.auth.uid || isAdmin()`.
- Every `create` and `update` invokes its `isValid*` helper, and every `update` enumerates allowed mutable fields via `affectedKeys().hasOnly(...)`.

## 2. Adversarial Payloads ("Dirty Dozen")
1. Self-escalation: User creates `users_public/{uid}` with `role: "ADMIN"`. -> Rejected.
2. Admin marker spoof: Non-admin writes `admins/{uid}`. -> Rejected.
3. Unverified email spoof: Token with `email: "elt65132@gmail.com"` and `email_verified: false`. -> Rejected.
4. PII read leak: User B attempts `get` on `users_private/{userA}`. -> Rejected.
5. Ownership hijack on create: User A creates `projects/p1` with `ownerId: "userB"`. -> Rejected.
6. Shadow field injection: User A creates `projects/p1` with extra `isVerified: true`. -> Rejected.
7. ID poisoning: User A creates `projects/{1500_char_id}`. -> Rejected.
8. Orphaned version write: User B creates `projects/{pA}/versions/v1`. -> Rejected by Master Gate.
9. Immutable field mutation: User A updates `projects/p1` changing `createdAt` or `ownerId`. -> Rejected.
10. Blanket list scrape: User A lists `/projects` without owner filter. -> Rejected by `allow list`.
11. Timestamp forgery: Client supplies forged `createdAt` != `request.time`. -> Rejected.
12. Value poisoning: User updates `projects/p1` setting `title` to a 5000-char string or boolean. -> Rejected by `isValidProject()`.
