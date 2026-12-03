# Security Specification — School Award List & Result Card Manager

## 1. Data Invariants
1. Every school entity (`schoolSettings`, `classes`, `students`, `subjects`, `examinations`, `markSheets`) belongs to a single `ownerId` workspace and optionally grants bounded read / marks-entry access to up to 20 authorized teachers via `memberUids`.
2. Bootstrapped Administrator (`murtazaestscience@gmail.com` with `email_verified == true`) has full administrative override across the school workspace.
3. Students, Subjects, and Examinations CANNOT be created without an existing parent `classes/{classId}` document (`exists()` relational check).
4. MarkSheets CANNOT be created without an existing parent `examinations/{examId}` document (`exists()` relational check).
5. Deleting Students, Classes, Subjects, Examinations, or MarkSheets is strictly restricted to the workspace Admin (`ownerId == request.auth.uid || isBootstrappedAdmin()`). Authorized teachers can ONLY enter or update marks on active (non-locked) examinations.
6. Locked examinations (`status == 'locked'`) are terminal for non-admin updates; only the Admin may unlock or modify them.
7. User PII (`email`) is strictly isolated in `/users/{userId}/private/{docId}` readable/writable only by `userId == request.auth.uid` or bootstrapped admin.
8. Every `allow list` rule evaluates `resource.data` directly with ZERO `get()` or `exists()` calls to prevent O(n) read amplification and prevent cross-workspace scraping.
9. Aggregate site-wide user counts (`/siteStats/users`) contain zero PII (no emails, no UIDs, no phone numbers) and are readable via direct `get` by all verified signed-in users (`list` disabled; non-admin updates bounded strictly to +0/+1 deltas).

## 2. The Dirty Dozen Adversarial Payloads (Must All Return PERMISSION_DENIED)
1. **Unverified Email Admin Spoof**: `email == 'murtazaestscience@gmail.com'` with `email_verified: false` attempting read/write.
2. **Cross-Tenant List Scraping**: Unauthorized user calling `list` on `/students` without owning or being in `memberUids`.
3. **Shadow Field Injection on Student Create**: Valid student payload plus ghost field `isAdmin: true`.
4. **Oversized Document ID Poisoning**: Attempting `create` at `/students/<200-char-junk-id>`.
5. **Orphaned Student Record**: Creating `/students/s1` referencing a non-existent `classId: "ghost_class"`.
6. **Teacher Deleting Student**: Authorized teacher (`uid in memberUids`, not `ownerId`) attempting `delete` on `/students/s1`.
7. **Teacher Deleting MarkSheet**: Authorized teacher attempting `delete` on `/markSheets/ms1`.
8. **Locked Examination Tampering**: Authorized teacher attempting `update` on `/markSheets/ms1` when parent exam has `status == 'locked'`.
9. **Immutable Field Hijack**: Updating `/students/s1` while modifying `ownerId` or `createdAt`.
10. **Client Timestamp Forgery**: Creating `/classes/c1` with client-forged `createdAt` instead of `request.time`.
11. **PII Leak Attempt**: Signed-in user B attempting `get` on `/users/userA/private/info`.
12. **Array Exhaustion Attack**: Creating `/classes/c1` with 50 sections (`sections.size() > 20`) or `memberUids.size() > 20`.
13. **Site Stats Inflation / List Scraping**: Non-admin user calling `list` on `/siteStats` or updating `/siteStats/users` with `totalUsers` increased by `> 1`.

