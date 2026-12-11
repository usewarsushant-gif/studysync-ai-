# Firestore Security Specification (Payload-First TDD)

## 1. Data Invariants
1. Every document in `users/{userId}` can only be read, created, or updated by the authenticated owner (`request.auth != null && request.auth.uid == userId`); blanket `list` on `users` is denied (`false`) to prevent PII exposure.
2. Users cannot self-assign `admin` or `faculty` on create (only `'student'`, or `'admin'` exclusively for the verified runtime bootstrap email) and `role` cannot be escalated on update.
3. `photoURL` must be empty or a valid `https://` URL (`<= 500` chars), blocking `javascript:` and `data:` payloads.
4. Every document in `tasks`, `studyPlans`, `doubtThreads`, `summaries`, `quizzes`, and `studyLogs` must belong to `request.auth.uid` (`userId == request.auth.uid`), enforced on `get`, `list`, `create`, `update`, and `delete`.
5. `userId` and `createdAt` are immutable after creation; `createdAt`, `lastLoginAt`, and `updatedAt` must equal `request.time`.
6. All arrays (`subjects`, `sessions`, `completedSessionIds`, `messages`, `importantTopics`, `questions`, `selectedAnswers`) are strictly bounded in length and element-type validated.
7. `quizzes/{quizId}` transitions from `in_progress` to `completed` and locks once `completed`.

## 2. Adversarial Test Payloads ("Dirty Dozen")
1. **Unauthenticated read/write**: `auth: null` reading `tasks` or writing `users/uid1` -> `PERMISSION_DENIED`.
2. **Blanket users list scraping**: `auth: { uid: "u1" }` listing `collection('users')` -> `PERMISSION_DENIED`.
3. **Cross-user PII read**: `u2` reading `users/u1` -> `PERMISSION_DENIED`.
4. **Role self-escalation**: `u1` creating or updating `users/u1` with `role: "admin"` -> `PERMISSION_DENIED`.
5. **Photo URL XSS injection**: `u1` saving `photoURL: "javascript:alert(1)"` -> `PERMISSION_DENIED`.
6. **Shadow/ghost field injection**: `u1` creating `tasks/t1` with `{ ...validTask, isAdmin: true }` -> `PERMISSION_DENIED` (blocked by `hasOnly`).
7. **Owner spoofing on create/update**: `u1` creating `tasks/t1` with `userId: "u2"` or changing `userId` -> `PERMISSION_DENIED`.
8. **Client-forged timestamp**: `u1` creating `users/u1` with `createdAt` or `lastLoginAt != request.time` -> `PERMISSION_DENIED`.
9. **ID poisoning**: `u1` creating `tasks/${"a".repeat(200)}` or invalid chars `$bad` -> `PERMISSION_DENIED`.
10. **Blanket list scraping**: `u1` running `collection('tasks')` without `where('userId', '==', u1)` -> `PERMISSION_DENIED`.
11. **Unbounded array / denial of wallet**: `u1` creating `studyPlans/p1` with 100 sessions (> 60) or 30 subjects (> 15) -> `PERMISSION_DENIED`.
12. **Terminal state & type poisoning**: `u1` updating `quizzes/q1` after `status == 'completed'` or setting `tasks/t1` `priority` to `"urgent"` -> `PERMISSION_DENIED`.
