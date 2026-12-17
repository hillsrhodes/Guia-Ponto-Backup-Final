# GuiaPonto Firestore Security Specification (Phase 0 — Payload-First Security TDD)

## 1. Data Invariants
1. **Identity Integrity:** No user may create a document claiming another user's `uid`, `ownerId`, `authorId`, `senderId`, or `referrerId`, nor create an `/admins/{uid}` document or escalate `role` to `'admin'` unless `request.auth.token.email_verified == true && request.auth.token.email == 'surfads01@gmail.com'`.
2. **PII Isolation:** Emails, phones, CNPJ/CPF documents, and commercial leads are stored in `/users/{userId}/private/info`, `/leads/{leadId}`, `/newsletterSubscribers/{subscriberId}`, and `/referrals/{referralId}` and may only be read by the document owner/participant or a verified platform admin (`surfads01@gmail.com`). `/panelPermissions/{configId}` stores zero personal PII.
3. **Centralized Panel Permissions Integrity:** Only a verified `'admin'` (`surfads01@gmail.com`) may create or update `/panelPermissions/{configId}`; `updatedByUid` must equal `request.auth.uid`, all integer quotas are strictly bounded, and `delete` is forbidden.
4. **Directory Verification & Plan Integrity:** A merchant creating or editing `/businesses/{businessId}` cannot self-assign `verified: true`, `featured: true`, `plan: 'premium'`, `plan: 'enterprise'`, or `status: 'active'` via client writes; only an admin may modify verification, featured status, or paid plan fields.
5. **Master Gate Relational Integrity:** Every review under `/businesses/{businessId}/reviews/{reviewId}` must reference an existing parent `/businesses/{businessId}` document, and every review under `/businessReviews/{reviewId}` must reference a verified `/users/{authorId}/public/profile` and a valid directory or Firestore business ID, with `rating` between 1 and 5, `authorVerified == true`, `helpfulCount == 0` on creation, and immutable `authorId`/`businessId`/`createdAt`.
6. **Temporal Integrity:** All `createdAt` values on create and `updatedAt` values on create/update must equal `request.time`. `createdAt` is immutable on update.
7. **Terminal State Locking:** Leads in `status: 'archived'` and referrals in `status: 'converted'` cannot be mutated by non-admin users.
8. **Atomic Helpful Votes:** Helpful votes under `/businessReviews/{reviewId}/helpfulVotes/{voterId}` enforce `voterId == request.auth.uid` and require atomic `helpfulCount + 1` increment via `existsAfter`/`getAfter`.

## 2. The "Dirty Dozen" Adversarial Payloads
1. **Role Self-Escalation (`/users`):** Creating or updating `/users/{uid}/public/profile` with `role: "admin"` as a non-`surfads01@gmail.com` user. -> `PERMISSION_DENIED`
2. **Admin Registry Forgery (`/admins`):** Creating `/admins/{uid}` with `role: "admin"` while signed in as `attacker@gmail.com`. -> `PERMISSION_DENIED`
3. **Panel Permissions Tampering (`/panelPermissions`):** Non-admin user updating `/panelPermissions/global` with `allowUserAiAssistant: true` or `freePlanAdLimit: 999`. -> `PERMISSION_DENIED`
4. **Shadow Ghost Field on Business Create:** Creating `/businesses/{id}` with extra field `isAdminApproved: true` or `verified: true`. -> `PERMISSION_DENIED`
5. **Identity Spoofing on Business Create:** Creating `/businesses/{id}` with `ownerId: "victim-uid"` while signed in as `"attacker-uid"`. -> `PERMISSION_DENIED`
6. **Update-Gap Privilege Escalation:** Owner updating `/businesses/{id}` to set `featured: true` or `plan: "enterprise"`. -> `PERMISSION_DENIED`
7. **Orphaned Review Write:** Creating `/businesses/nonexistent_biz/reviews/rev1` or `/businessReviews/rev1` for an unknown `businessId` or unverified user. -> `PERMISSION_DENIED`
8. **Review XP/Helpful Tampering:** Creating a review with `helpfulCount: 999` or rating `99`, or incrementing `helpfulCount` without creating a `/helpfulVotes/{uid}` doc atomically. -> `PERMISSION_DENIED`
9. **PII Cross-User Read:** User A attempting `get` or `list` on `/users/userB/private/info` or `/leads` without ownership filter. -> `PERMISSION_DENIED`
10. **Admin Email Spoofing (Unverified Email):** Request with `email: "surfads01@gmail.com"` and `email_verified: false`. -> `PERMISSION_DENIED`
11. **Resource Poisoning via Oversized ID:** Accessing `/businesses/`, `/admins/`, or `/panelPermissions/` with a 200-char ID or invalid characters (`../etc`). -> `PERMISSION_DENIED`
12. **Temporal Forgery:** Creating `/admins/{uid}`, `/panelPermissions/global`, or `/businesses/{id}` with `createdAt` backdated to `2020-01-01T00:00:00Z` instead of `request.time`. -> `PERMISSION_DENIED`
