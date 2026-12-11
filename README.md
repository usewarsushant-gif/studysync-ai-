# StudySync AI – AI-Powered Adaptive Learning and Academic Automation System

StudySync AI is a full-stack B.Tech Computer Science & Engineering (Data Science) academic platform combining **Cloud SQL PostgreSQL**, **Drizzle ORM**, **Google Gemini AI (`gemini-4-hydrogen`)**, **Gemini Embeddings (`gemini-embedding-2`)**, **Retrieval-Augmented Generation (RAG)**, **Explainable Adaptive Scoring**, **Background Automation**, and **Role-Based Access Control (Student, Faculty, Administrator)**.

---

## Architecture & Runtime Adaptation

- **Frontend**: React 19, TypeScript, Vite, Tailwind CSS, React Router, Recharts, Lucide React.
- **Backend**: Node.js 22 + Express (`server.ts`) exposing protected REST APIs (`/api/*`), OpenAPI 3.0 spec (`/api/docs`), and `node-cron` background automation scheduler.
- **Database**: **Cloud SQL PostgreSQL** managed with Drizzle ORM across **39 normalized relational tables** (`src/db/schema.ts`).
- **Vector RAG Store**: `unpdf` page-by-page PDF extraction + overlapping text chunking + `gemini-embedding-2` vector embeddings stored in PostgreSQL `document_chunks.embedding_json` with strict per-user isolation and cosine-similarity ranking.
- **Intelligent Automation Engine**: Event-driven & cron-scheduled `Trigger → Condition → Action` workflows (`server/services/automationEngine.ts`) with idempotency keys, retry handling, adaptive revision priority escalation, deduplicated deadline reminders, attendance shortage alerts, milestone badge evaluations, auto-generated practice quizzes, and Gemini weekly performance reports.
- **Extended Academic Modules**: AI Coding Assistant (static analysis for C, C++, Python, Java, JavaScript + practice challenges), AI Career & Resume Assistant, Smart Attendance Management (manual vs verified tracking + shortage recovery calculator), AI Voice Assistant (Web Speech API + TTS), Gamification & Streaks, and AI Exam Preparation Mode (syllabus tracker, timed mock tests, explainable readiness indicator).
- **Authentication & RBAC**: Firebase Authentication (`verifyIdToken` via `firebase-admin`) mapped to PostgreSQL `roles` & `users` (`student`, `faculty`, `admin`).

---

## Normalized PostgreSQL Schema (39 Tables)

1. `roles` (`student`, `faculty`, `admin`)
2. `users` (Firebase UID mapping, branch, semester, daily goal, active flag)
3. `subjects` (Course catalog, difficulty, credits, faculty owner)
4. `student_subjects` (Enrolled subjects, exam dates, target grades)
5. `documents` (Uploaded PDFs & faculty course resources)
6. `document_chunks` (Page-indexed chunks + `embedding_json` vectors)
7. `conversations` (RAG conversation threads)
8. `chat_messages` (Messages with JSON source citations & context sufficiency flag)
9. `summaries` (Chapter summaries, important topics, key definitions, revision notes, Q&A sets)
10. `quizzes` (Generated quiz metadata & time limits)
11. `quiz_questions` (4-option MCQs, correct index, explanations)
12. `quiz_attempts` (Scores, percentages, elapsed time, status)
13. `quiz_responses` (Per-question student selections & correctness)
14. `study_plans` (Adaptive timetables)
15. `study_sessions` (Daily sessions, break suggestions, priority rank, actual hours)
16. `assignments` (Faculty-published assignments)
17. `tasks` (Student personal & synced assignment tasks)
18. `notifications` (Automated deadline, study plan, revision, and weekly summary alerts)
19. `announcements` (Faculty/admin announcements)
20. `activity_logs` (Study hours & platform audit logs)
21. `automation_preferences` (Configurable reminder windows, quiz frequency, weak-topic thresholds, and feature toggles)
22. `automation_rules` (Visual `Trigger → Condition → Action` workflow rules)
23. `automation_runs` (Execution audit logs, retry attempts, duration, error diagnostics, and unique idempotency keys)
24. `weekly_reports` (Persisted weekly academic metrics, attendance/career context & Gemini improvement suggestions)
25. `revision_queue` (Adaptive weak-topic revision queue with failure streaks & priority escalation)
26. `attendance_subjects` (Tracked subjects with target attendance percentage & source metadata)
27. `attendance_records` (Date-indexed present/absent logs distinguishing `manual` vs faculty/admin `verified`)
28. `resumes` (Uploaded `.pdf`/`.txt` resumes, extracted profile JSON, missing skills & role match score)
29. `career_profiles` (Target career role, interests, current skills, 4-phase roadmaps & interview prep)
30. `coding_sessions` (AI Coding Assistant static explain/debug/optimize/concept sessions)
31. `coding_questions` (Generated practice problems, sample I/O, step-by-step solutions & completion state)
32. `learning_points` (Idempotent verified activity points ledger keyed by `(user_id, reference_key)`)
33. `achievements` (Unlocked milestone badges with bonus points)
34. `student_streaks` (Daily learning streaks, level progress, total points & weekly goal targets)
35. `exam_syllabi` (Subject exam syllabi, explainable readiness score, important topics & revision plans)
36. `exam_topics` (Unit/topic completion & high-yield priority tracking)
37. `mock_tests` (Timed subject mock exams generated from syllabus topics)
38. `mock_test_attempts` (Auto-graded mock exam scores, elapsed time & detected weak topics)
39. `voice_interaction_logs` (Web Speech voice/text queries, Gemini responses & TTS usage logs)

---

## Explainable Adaptive Learning Engine (`server/algorithms/adaptiveEngine.ts`)

Each enrolled subject receives a deterministic **Priority Score**:

```
PriorityScore = 0.50 × (100 - AvgQuizScore)
              + 0.25 × DifficultyWeight
              + 0.15 × PendingTaskRatio
              + 0.10 × ExamUrgency
```

- Calculates statistical **Z-scores** (`(subjectAvg - mean) / stdDev`) across subjects.
- Categorizes subjects into **Critical Focus**, **Needs Practice**, or **Proficient**.
- Feeds directly into the AI Study Planner and Automation Notification Engine.

---

## Commands

- `npm run dev` — Start Express API + Vite SPA + Background Cron Scheduler on port `3000`
- `npm run build` — Build production Vite frontend bundle
- `npm run lint` — TypeScript strict check (`tsc --noEmit`)
- `npm test` — Run backend test suite (`tsx --test server/tests/app.test.ts`)
- `GET /api/docs` — View OpenAPI 3.0 JSON endpoint documentation
- `GET /api/health` — Verify server & Gemini configuration status
