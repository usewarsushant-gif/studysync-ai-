# Firestore Security Specification (Payload-First TDD)

## 1. Data Invariants
1. Every document in `users/{userId}` can only be read, created, or updated by `request.auth.uid == userId` with `request.auth.token.email_verified == true`.
2. Every document in `tasks`, `studyPlans`, `doubtThreads`, `summaries`, `quizzes`, and `studyLogs` must belong to `request.auth.uid` (`userId == request.auth.uid`), enforced on `get`, `list`, `create`, `update`, and `delete`.
3. `userId` and `createdAt` are immutable after creation; `createdAt` and `updatedAt` must equal `request.time`.
4. All arrays (`subjects`, `sessions`, `completedSessionIds`, `messages`, `importantTopics`, `questions`, `selectedAnswers`) are strictly bounded in length and element-type validated.
5. `quizzes/{quizId}` transitions from `in_progress` to `completed` and locks once `completed`.

## 2. Adversarial Test Payloads ("Dirty Dozen")
1. **Unauthenticated read/write**: `auth: null` reading `tasks` or writing `users/uid1` -> `PERMISSION_DENIED`.
2. **Unverified email write**: `auth: { uid: "u1", token: { email_verified: false } }` creating a task -> `PERMISSION_DENIED`.
3. **Cross-user PII read**: `u2` reading `users/u1` -> `PERMISSION_DENIED`.
4. **Shadow/ghost field injection**: `u1` creating `tasks/t1` with `{ ...validTask, isAdmin: true }` -> `PERMISSION_DENIED` (blocked by `hasOnly`).
5. **Owner spoofing on create**: `u1` creating `tasks/t1` with `userId: "u2"` -> `PERMISSION_DENIED`.
6. **Owner reassignment on update**: `u1` updating `tasks/t1` to change `userId` -> `PERMISSION_DENIED`.
7. **Client-forged timestamp**: `u1` creating `tasks/t1` with `createdAt: oldTimestamp` (`!= request.time`) -> `PERMISSION_DENIED`.
8. **ID poisoning**: `u1` creating `tasks/${"a".repeat(200)}` or invalid chars `$bad` -> `PERMISSION_DENIED`.
9. **Blanket list scraping**: `u1` running `collection('tasks')` without `where('userId', '==', u1)` -> `PERMISSION_DENIED`.
10. **Unbounded array / denial of wallet**: `u1` creating `studyPlans/p1` with 100 sessions (> 60) or 30 subjects (> 15) -> `PERMISSION_DENIED`.
11. **Terminal state bypass**: `u1` updating `quizzes/q1` after `status == 'completed'` -> `PERMISSION_DENIED`.
12. **Type poisoning**: `u1` updating `tasks/t1` `priority` to `"urgent"` (not in enum) or `title` > 160 chars -> `PERMISSION_DENIED`.
