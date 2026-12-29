# Security Specification — Invite-Only Rozkrój Pro

## Data Invariants
1. A user profile (`users/{userId}`) and private record (`users/{userId}/private/info`) can only belong to `request.auth.uid == userId`.
2. `allowedUsers/{emailHash}` is writable and listable ONLY by verified admins (`baluch.arek@gmail.com` or presence in `/admins/{uid}`). Regular verified users may only `get` their own document (matching `email == request.auth.token.email.lower()`).
3. Every `projects/{projectId}` document belongs to `ownerId == request.auth.uid`, has a bounded `materials` list (1..20) with `materialCount == materials.size()`, and enforces immutable `ownerId` and `createdAt`.
4. Only verified administrators may read or list `contactMessages` or list all `users`.
5. The proprietary cutting optimizer engine (`server/engine/optimizer-engine.js`) lives exclusively on the server and is never served statically. `POST /api/calculate` requires a cryptographically verified Firebase ID token (RS256 against Google public certs) and membership in `allowedUsers` (or admin email).

## Adversarial Test Cases
1. Unverified admin email updating `/allowedUsers/{hash}` → `PERMISSION_DENIED`.
2. Regular user listing `/allowedUsers` → `PERMISSION_DENIED`.
3. Regular user reading another user's `/allowedUsers/{otherHash}` → `PERMISSION_DENIED`.
4. Regular user creating `/allowedUsers/{selfHash}` → `PERMISSION_DENIED`.
5. Non-admin modifying `allowedUsers` `email` or `addedBy` on update → `PERMISSION_DENIED`.
6. Shadow field on project create (`isAdmin: true`) → `PERMISSION_DENIED`.
7. Owner spoofing on project create (`ownerId: otherUid`) → `PERMISSION_DENIED`.
8. Unbounded project `materials` array (> 20) → `PERMISSION_DENIED`.
9. Unauthenticated request to `POST /api/calculate` → HTTP `401`.
10. Authenticated but non-allowlisted user calling `POST /api/calculate` → HTTP `403`.
11. Direct HTTP GET to `/engine/optimizer-engine.js` or `/server/engine/optimizer-engine.js` → not served.
12. Contact message payload bomb (> 5000 chars or extra field) → `PERMISSION_DENIED`.
