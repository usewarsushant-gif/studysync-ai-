import assert from 'node:assert/strict';
import test from 'node:test';
import type { NextFunction, Response } from 'express';
import { z } from 'zod';
import {
  DEFAULT_GUEST_UID,
  requireRole,
  resolveGuestUidFromHeader,
  type AuthRequest,
} from '../middleware/auth.ts';
import {
  buildIdempotencyKey,
  computeNextRunDate,
  evaluateCondition,
} from '../services/automationEngine.ts';
import { chunkTextByPages, cosineSimilarity } from '../services/ragService.ts';
import { computeSubjectAttendanceStats } from '../services/attendanceAnalytics.ts';
import { computeLevelFromPoints } from '../services/gamificationService.ts';
import { computeExplainableReadinessScore } from '../routes/gamificationAndExam.ts';
import {
  analyzeStudentDeterministicTs,
  computeSpacedDates,
  DEFAULT_SCORING_WEIGHTS,
  normalizeWeights,
  runPythonAnalyzer,
  type AnalyzerPayload,
} from '../services/learningTwinEngine.ts';
import { isValidGuestId, sanitizeHttpsPhotoUrl } from '../../src/lib/guestSession.ts';

function createMockRes() {
  const res = {
    statusCode: 200,
    body: null as unknown,
    status(code: number) {
      this.statusCode = code;
      return this;
    },
    json(payload: unknown) {
      this.body = payload;
      return this;
    },
  };
  return res;
}

test('RAG chunkTextByPages splits multi-page text with overlap and preserves page numbers', () => {
  const page1 = 'Normalization in DBMS eliminates redundancy. '.repeat(25);
  const page2 = 'Banker algorithm checks safe sequence for deadlock avoidance.';
  const chunks = chunkTextByPages([page1, page2], 400, 80);

  assert.ok(chunks.length >= 3, 'Should produce multiple chunks across pages');
  assert.equal(chunks[0].pageNumber, 1);
  assert.equal(chunks[chunks.length - 1].pageNumber, 2);
  assert.ok(chunks[chunks.length - 1].content.includes('Banker algorithm'));
});

test('RAG cosineSimilarity computes accurate vector similarity bounds', () => {
  const identical = cosineSimilarity([1, 2, 3], [1, 2, 3]);
  const orthogonal = cosineSimilarity([1, 0, 0], [0, 1, 0]);
  const opposite = cosineSimilarity([1, 0], [-1, 0]);

  assert.ok(Math.abs(identical - 1) < 1e-6);
  assert.equal(orthogonal, 0);
  assert.ok(Math.abs(opposite + 1) < 1e-6);
  assert.equal(cosineSimilarity([], [1, 2]), 0);
});

test('Adaptive priority scoring formula ranks weak high-difficulty subjects higher', () => {
  const computeScore = (
    avgQuizScore: number,
    difficulty: 'easy' | 'medium' | 'hard',
    pendingTasks: number,
    totalTasks: number,
    daysToExam: number
  ) => {
    const diffWeight = difficulty === 'hard' ? 85 : difficulty === 'easy' ? 25 : 55;
    const taskRatio = totalTasks > 0 ? (pendingTasks / totalTasks) * 100 : 0;
    const urgency = Math.max(10, Math.min(100, 100 - daysToExam * 4));
    return Number(
      (
        0.5 * (100 - avgQuizScore) +
        0.25 * diffWeight +
        0.15 * taskRatio +
        0.1 * urgency
      ).toFixed(1)
    );
  };

  const osWeakScore = computeScore(40, 'hard', 2, 2, 6);
  const dbmsStrongScore = computeScore(85, 'medium', 0, 2, 20);

  assert.ok(osWeakScore > dbmsStrongScore, 'Weak OS subject must rank higher priority than strong DBMS');
  assert.equal(osWeakScore, 73.8);
});

test('Guest Mode middleware resolves valid X-Guest-Id and falls back cleanly on missing/malformed headers', () => {
  assert.equal(resolveGuestUidFromHeader(undefined), DEFAULT_GUEST_UID);
  assert.equal(resolveGuestUidFromHeader('bad!id'), DEFAULT_GUEST_UID);
  assert.equal(resolveGuestUidFromHeader('guest_abc12345'), 'guest_abc12345');
  assert.equal(resolveGuestUidFromHeader(['guest_first_id_1', 'other']), 'guest_first_id_1');
});

test('RBAC requireRole enforces student vs faculty/admin boundaries', () => {
  const guard = requireRole(['faculty', 'admin']);

  const studentReq = {
    user: {
      id: 1,
      uid: 'u1',
      email: 'student@uni.edu',
      displayName: 'Student',
      roleName: 'student',
      branch: 'CSE',
      semester: 'Sem 6',
      college: 'IET',
      dailyStudyGoalHours: 4,
      isActive: true,
      seededDemo: false,
    },
  } as AuthRequest;
  const resStudent = createMockRes();
  let allowedStudent = false;
  guard(studentReq, resStudent as unknown as Response, () => {
    allowedStudent = true;
  });
  assert.equal(resStudent.statusCode, 403);
  assert.equal(allowedStudent, false);

  const facultyReq = {
    user: { ...studentReq.user!, roleName: 'faculty' },
  } as AuthRequest;
  const resFaculty = createMockRes();
  let allowedFaculty = false;
  guard(facultyReq, resFaculty as unknown as Response, () => {
    allowedFaculty = true;
  });
  assert.equal(allowedFaculty, true);
});

test('Quiz scoring & Zod payload validation reject invalid inputs cleanly', () => {
  const quizQuestions = [
    { id: 1, correctIndex: 2 },
    { id: 2, correctIndex: 0 },
    { id: 3, correctIndex: 1 },
    { id: 4, correctIndex: 3 },
  ];
  const answers = new Map<number, number>([
    [1, 2],
    [2, 1],
    [3, 1],
    [4, 3],
  ]);

  let score = 0;
  for (const q of quizQuestions) {
    if (answers.get(q.id) === q.correctIndex) score += 1;
  }
  const percentage = Math.round((score / quizQuestions.length) * 100);
  assert.equal(score, 3);
  assert.equal(percentage, 75);

  const taskSchema = z.object({
    title: z.string().trim().min(1).max(160),
    dueDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  });
  assert.equal(taskSchema.safeParse({ title: 'Lab 4', dueDate: '2026-12-20' }).success, true);
  assert.equal(taskSchema.safeParse({ title: '', dueDate: 'bad-date' }).success, false);
});

test('Automation Engine evaluateCondition handles score_below, task_incomplete, and pdf_processed', () => {
  assert.equal(
    evaluateCondition(
      { conditionField: 'score_below', conditionOperator: 'lt', conditionValue: '50' },
      { percentage: 42 }
    ),
    true
  );
  assert.equal(
    evaluateCondition(
      { conditionField: 'score_below', conditionOperator: 'lt', conditionValue: '50' },
      { percentage: 50 }
    ),
    false
  );
  assert.equal(
    evaluateCondition(
      { conditionField: 'score_below', conditionOperator: 'lte', conditionValue: '50' },
      { percentage: 50 }
    ),
    true
  );
  assert.equal(
    evaluateCondition(
      { conditionField: 'task_incomplete', conditionOperator: 'eq', conditionValue: 'true' },
      { hasPendingTasks: false }
    ),
    false
  );
  assert.equal(
    evaluateCondition(
      { conditionField: 'pdf_processed', conditionOperator: 'eq', conditionValue: 'true' },
      { documentId: 9 }
    ),
    true
  );
});

test('Automation Engine buildIdempotencyKey and computeNextRunDate ensure deduplicated runs', () => {
  const keyA = buildIdempotencyKey({
    ruleId: 12,
    triggerType: 'quiz_submitted',
    payload: { attemptId: 88 },
  });
  const keyB = buildIdempotencyKey({
    ruleId: 12,
    triggerType: 'quiz_submitted',
    payload: { attemptId: 88 },
  });
  const keyC = buildIdempotencyKey({
    ruleId: 12,
    triggerType: 'quiz_submitted',
    payload: { attemptId: 89 },
  });

  assert.equal(keyA, keyB);
  assert.notEqual(keyA, keyC);
  assert.equal(computeNextRunDate('event'), null);
  assert.ok(computeNextRunDate('0 */6 * * *') instanceof Date);
});

test('Smart Attendance Analytics calculates shortage, manual vs verified counts, and exact classesNeeded', () => {
  // 13 present out of 20 classes = 65%, target 75% => need (75*20 - 100*13)/(100-75) = 200/25 = 8 classes
  const records = [
    ...Array.from({ length: 10 }, () => ({ status: 'present', sourceType: 'manual' })),
    ...Array.from({ length: 3 }, () => ({ status: 'present', sourceType: 'verified' })),
    ...Array.from({ length: 7 }, () => ({ status: 'absent', sourceType: 'manual' })),
  ];
  const stats = computeSubjectAttendanceStats(records, 75);

  assert.equal(stats.totalClasses, 20);
  assert.equal(stats.attendedClasses, 13);
  assert.equal(stats.absentClasses, 7);
  assert.equal(stats.manualCount, 17);
  assert.equal(stats.verifiedCount, 3);
  assert.equal(stats.percentage, 65);
  assert.equal(stats.shortage, true);
  assert.equal(stats.classesNeeded, 8);

  const healthy = computeSubjectAttendanceStats(
    Array.from({ length: 8 }, () => ({ status: 'present', sourceType: 'verified' })),
    75
  );
  assert.equal(healthy.shortage, false);
  assert.equal(healthy.classesNeeded, 0);
});

test('Gamification level computation and Exam Readiness score remain deterministic and explainable', () => {
  assert.equal(computeLevelFromPoints(0), 1);
  assert.equal(computeLevelFromPoints(149), 1);
  assert.equal(computeLevelFromPoints(150), 2);
  assert.equal(computeLevelFromPoints(320), 3);

  const readiness = computeExplainableReadinessScore({
    completedTopics: 8,
    totalTopics: 10,
    importantCompleted: 3,
    importantTotal: 4,
    avgAssessmentPct: 80,
  });
  // 0.45 * 80 + 0.35 * 80 + 0.20 * 75 = 36 + 28 + 15 = 79
  assert.equal(readiness.readinessScore, 79);
  assert.ok(readiness.summary.includes('not an exam outcome guarantee'));
});

test('Automation Engine evaluateCondition supports attendance_below threshold checks', () => {
  assert.equal(
    evaluateCondition(
      { conditionField: 'attendance_below', conditionOperator: 'lt', conditionValue: '75' },
      { attendancePercentage: 68 }
    ),
    true
  );
  assert.equal(
    evaluateCondition(
      { conditionField: 'attendance_below', conditionOperator: 'lt', conditionValue: '75' },
      { attendancePercentage: 75 }
    ),
    false
  );
  assert.equal(
    evaluateCondition(
      { conditionField: 'attendance_below', conditionOperator: 'lte', conditionValue: '75' },
      { attendancePercentage: 75 }
    ),
    true
  );
});

test('Learning Twin analyzer reports honest empty baseline when student has zero activity', async () => {
  const emptyPayload: AnalyzerPayload = {
    userId: 99,
    weakThreshold: 60,
    weights: DEFAULT_SCORING_WEIGHTS,
    topics: [],
    studyMetrics: {
      totalStudyHours: 0,
      activeDaysLast14: 0,
      completedSessionsCount: 0,
      totalSessionsCount: 0,
      completedTasksCount: 0,
      totalTasksCount: 0,
      currentStreak: 0,
    },
  };

  const pyRes = await runPythonAnalyzer(emptyPayload);
  const tsRes = analyzeStudentDeterministicTs(emptyPayload);

  assert.equal(pyRes.hasActivityData, false);
  assert.equal(pyRes.overallProgressScore, 0);
  assert.equal(pyRes.avgQuizAccuracy, 0);
  assert.equal(pyRes.analysisMetadata.sklearnUsed, false);
  assert.equal(pyRes.analysisMetadata.minimumQuizEvidenceMet, false);
  assert.equal(tsRes.hasActivityData, false);
  assert.equal(tsRes.overallProgressScore, 0);
});

test('Learning Twin minimum-evidence guard never marks a single-quiz topic weak and classifies multi-attempt gaps accurately', async () => {
  const payload: AnalyzerPayload = {
    userId: 42,
    weakThreshold: 60,
    weights: DEFAULT_SCORING_WEIGHTS,
    topics: [
      {
        subjectId: 1,
        subjectName: 'DBMS',
        topicName: 'B+ Trees',
        attempts: [{ percentage: 30, correctAnswers: 1, totalQuestions: 3, timestamp: '2026-12-10T10:00:00Z' }],
        revisionScores: [],
        topicCompletionPct: 0,
        repeatedMistakeCount: 0,
        lastPracticedAt: '2026-12-10T10:00:00Z',
      },
      {
        subjectId: 2,
        subjectName: 'Operating Systems',
        topicName: 'Deadlocks',
        attempts: [
          { percentage: 75, correctAnswers: 3, totalQuestions: 4, timestamp: '2026-12-01T10:00:00Z' },
          { percentage: 50, correctAnswers: 2, totalQuestions: 4, timestamp: '2026-12-05T10:00:00Z' },
          { percentage: 40, correctAnswers: 2, totalQuestions: 5, timestamp: '2026-12-09T10:00:00Z' },
        ],
        revisionScores: [],
        topicCompletionPct: 40,
        repeatedMistakeCount: 3,
        lastPracticedAt: '2026-12-09T10:00:00Z',
      },
      {
        subjectId: 3,
        subjectName: 'Data Structures',
        topicName: 'Binary Search Trees',
        attempts: [
          { percentage: 85, correctAnswers: 4, totalQuestions: 5, timestamp: '2026-12-02T10:00:00Z' },
          { percentage: 95, correctAnswers: 5, totalQuestions: 5, timestamp: '2026-12-08T10:00:00Z' },
        ],
        revisionScores: [{ score: 92, completedAt: '2026-12-10T10:00:00Z' }],
        topicCompletionPct: 100,
        repeatedMistakeCount: 0,
        lastPracticedAt: '2026-12-10T10:00:00Z',
      },
    ],
    studyMetrics: {
      totalStudyHours: 8.5,
      activeDaysLast14: 5,
      completedSessionsCount: 4,
      totalSessionsCount: 6,
      completedTasksCount: 3,
      totalTasksCount: 5,
      currentStreak: 4,
    },
  };

  const pyRes = await runPythonAnalyzer(payload);
  const tsRes = analyzeStudentDeterministicTs(payload);

  const pySingle = pyRes.topics.find((t) => t.topicName === 'B+ Trees')!;
  const pyWeak = pyRes.topics.find((t) => t.topicName === 'Deadlocks')!;
  const pyStrong = pyRes.topics.find((t) => t.topicName === 'Binary Search Trees')!;

  assert.equal(pySingle.classification, 'Developing');
  assert.ok(pySingle.classificationReason.includes('Minimum-evidence guard'));
  assert.equal(pyWeak.classification, 'Needs Improvement');
  assert.equal(pyWeak.improvementTrend, 'declining');
  assert.ok(pyWeak.trendSlope < 0);
  assert.equal(pyStrong.classification, 'Strong');
  assert.ok(pyRes.weakSubjects.some((s) => s.subjectName === 'Operating Systems'));
  assert.ok(!pyRes.weakSubjects.some((s) => s.subjectName === 'DBMS'));
  assert.ok(pyRes.strongSubjects.some((s) => s.subjectName === 'Data Structures'));

  // Verify TS deterministic fallback matches Python analyzer classifications & scores
  const tsWeak = tsRes.topics.find((t) => t.topicName === 'Deadlocks')!;
  assert.equal(tsWeak.classification, pyWeak.classification);
  assert.equal(tsWeak.masteryScore, pyWeak.masteryScore);
  assert.equal(pyRes.overallProgressScore, tsRes.overallProgressScore);
});

test('Learning Twin weight normalization and spaced repetition interval dates are deterministic', () => {
  const normalized = normalizeWeights({
    quizAccuracy: 2,
    recentPerformance: 1,
    revisionPerformance: 1,
    topicCompletion: 0,
  });
  const sum =
    normalized.quizAccuracy +
    normalized.recentPerformance +
    normalized.revisionPerformance +
    normalized.topicCompletion;
  assert.ok(Math.abs(sum - 1) < 1e-4);
  assert.equal(normalized.quizAccuracy, 0.5);

  const base = new Date('2026-12-01T00:00:00Z');
  const slots = computeSpacedDates([1, 3, 7, 14], base);
  assert.equal(slots.length, 4);
  assert.deepEqual(
    slots.map((s) => s.scheduledDate),
    ['2026-12-02', '2026-12-04', '2026-12-08', '2026-12-15']
  );
});

test('Guest session helpers validate guest IDs and block unsafe avatar URLs', () => {
  assert.equal(isValidGuestId('guest_1234567890'), true);
  assert.equal(isValidGuestId('short'), false);
  assert.equal(isValidGuestId('../etc/passwd'), false);
  assert.equal(sanitizeHttpsPhotoUrl('https://example.com/avatar.png'), 'https://example.com/avatar.png');
  assert.equal(sanitizeHttpsPhotoUrl('javascript:alert(1)'), '');
  assert.equal(sanitizeHttpsPhotoUrl('http://insecure.example.com/a.png'), '');
});

test('Shared createApiApp handles /api/health and returns JSON 404 for unknown API routes', async () => {
  const { createApiApp } = await import('../app.ts');
  const http = await import('node:http');
  const app = createApiApp();
  const server = http.createServer(app);
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  try {
    const addr = server.address() as { port: number };
    const healthRes = await fetch(`http://127.0.0.1:${addr.port}/api/health`);
    assert.equal(healthRes.status, 200);
    const healthJson = (await healthRes.json()) as { status: string };
    assert.equal(healthJson.status, 'ok');

    const missingRes = await fetch(`http://127.0.0.1:${addr.port}/api/does-not-exist`);
    assert.equal(missingRes.status, 404);
    const missingJson = (await missingRes.json()) as { error: string };
    assert.equal(missingJson.error, 'API endpoint not found.');
  } finally {
    await new Promise<void>((resolve, reject) =>
      server.close((err) => (err ? reject(err) : resolve()))
    );
  }
});

test('Vercel api/index handler restores __path rewrite and serves Guest Mode 0-defaults when DB is unconfigured', async () => {
  const { default: handler } = await import('../../api/index.ts');
  const http = await import('node:http');
  const prevDbUrl = process.env.DATABASE_URL;
  const prevSqlHost = process.env.SQL_HOST;
  delete process.env.DATABASE_URL;
  delete process.env.SQL_HOST;

  const server = http.createServer((req, res) => handler(req, res));
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  try {
    const addr = server.address() as { port: number };
    const overviewRes = await fetch(
      `http://127.0.0.1:${addr.port}/api/index?__path=/api/analytics/overview`,
      { headers: { 'X-Guest-Id': 'guest_vercel_test_01' } }
    );
    assert.equal(overviewRes.status, 200);
    const overviewJson = (await overviewRes.json()) as {
      kpis: { totalSubjects: number; avgQuizScore: number };
      weeklyStudy: unknown[];
    };
    assert.equal(overviewJson.kpis.totalSubjects, 0);
    assert.equal(overviewJson.kpis.avgQuizScore, 0);
    assert.equal(overviewJson.weeklyStudy.length, 7);

    const tasksRes = await fetch(
      `http://127.0.0.1:${addr.port}/api/index?__path=/api/tasks`,
      { headers: { 'X-Guest-Id': 'guest_vercel_test_01' } }
    );
    assert.equal(tasksRes.status, 200);
    const tasksJson = (await tasksRes.json()) as { tasks: unknown[] };
    assert.deepEqual(tasksJson.tasks, []);

    const meRes = await fetch(
      `http://127.0.0.1:${addr.port}/api/index?__path=/api/auth/me`,
      { headers: { 'X-Guest-Id': 'guest_vercel_test_01' } }
    );
    assert.equal(meRes.status, 200);
    const meJson = (await meRes.json()) as { user: { displayName: string } };
    assert.equal(meJson.user.displayName, 'Guest Student');
  } finally {
    if (prevDbUrl !== undefined) process.env.DATABASE_URL = prevDbUrl;
    if (prevSqlHost !== undefined) process.env.SQL_HOST = prevSqlHost;
    await new Promise<void>((resolve, reject) =>
      server.close((err) => (err ? reject(err) : resolve()))
    );
  }
});

test('/api/health reports databaseConfigured=false without SQL env and /api/guest-ai validates payloads without 503', async () => {
  const { createApiApp } = await import('../app.ts');
  const http = await import('node:http');
  const prevDbUrl = process.env.DATABASE_URL;
  const prevSqlHost = process.env.SQL_HOST;
  delete process.env.DATABASE_URL;
  delete process.env.SQL_HOST;

  const app = createApiApp();
  const server = http.createServer(app);
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  try {
    const addr = server.address() as { port: number };
    const healthRes = await fetch(`http://127.0.0.1:${addr.port}/api/health`);
    assert.equal(healthRes.status, 200);
    const healthJson = (await healthRes.json()) as { status: string; databaseConfigured: boolean };
    assert.equal(healthJson.status, 'ok');
    assert.equal(healthJson.databaseConfigured, false);

    // Invalid payload triggers Zod 400 validation rather than 404 or 503 DB-not-configured
    const badQuizRes = await fetch(`http://127.0.0.1:${addr.port}/api/guest-ai/quiz/generate`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ subjectName: '', topic: '' }),
    });
    assert.equal(badQuizRes.status, 400);

    const badCodingRes = await fetch(`http://127.0.0.1:${addr.port}/api/guest-ai/coding/analyze`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ language: 'invalid_lang', mode: 'explain' }),
    });
    assert.equal(badCodingRes.status, 400);
  } finally {
    if (prevDbUrl !== undefined) process.env.DATABASE_URL = prevDbUrl;
    if (prevSqlHost !== undefined) process.env.SQL_HOST = prevSqlHost;
    await new Promise<void>((resolve, reject) =>
      server.close((err) => (err ? reject(err) : resolve()))
    );
  }
});

test('Guest browser storage persists profile, tasks, study plans, automation preferences, attendance, and analytics across simulated page refresh', async () => {
  const { createApiApp } = await import('../app.ts');
  const http = await import('node:http');
  const prevDbUrl = process.env.DATABASE_URL;
  const prevSqlHost = process.env.SQL_HOST;
  delete process.env.DATABASE_URL;
  delete process.env.SQL_HOST;

  const app = createApiApp();
  const server = http.createServer(app);
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const addr = server.address() as { port: number };
  const baseUrl = `http://127.0.0.1:${addr.port}`;

  // Install a clean localStorage shim simulating browser storage across page reloads
  const backingStore = new Map<string, string>();
  const mockLocalStorage = {
    getItem(key: string) {
      return backingStore.has(key) ? backingStore.get(key)! : null;
    },
    setItem(key: string, value: string) {
      backingStore.set(key, String(value));
    },
    removeItem(key: string) {
      backingStore.delete(key);
    },
    clear() {
      backingStore.clear();
    },
  };

  const prevWindow = (globalThis as { window?: unknown }).window;
  const origFetch = globalThis.fetch;
  (globalThis as { window: unknown }).window = {
    localStorage: mockLocalStorage,
  };
  globalThis.fetch = ((input: RequestInfo | URL, init?: RequestInit) => {
    if (typeof input === 'string' && input.startsWith('/')) {
      return origFetch(`${baseUrl}${input}`, init);
    }
    return origFetch(input, init);
  }) as typeof fetch;

  try {
    const { guestStore, clearGuestWorkspaceData } = await import('../../src/lib/guestStore.ts');
    const { getOrCreateGuestId } = await import('../../src/lib/guestSession.ts');
    const guestId = getOrCreateGuestId();

    // 1. Save preferences / profile
    await guestStore.updateProfile({
      displayName: 'Aarav Sharma',
      branch: 'B.Tech CSE (Data Science)',
      semester: 'Semester 6',
      college: 'IET Lucknow',
      dailyStudyGoalHours: 5.5,
    });

    // 2. Save task + mark completed
    const createdTask = await guestStore.createTask({
      title: 'Revise B+ Trees & Indexing',
      subjectName: 'Database Management Systems',
      description: 'Practice insertion and node split examples',
      dueDate: '2026-12-25',
      priority: 'high',
    });
    await guestStore.updateTask(createdTask.task.id, { status: 'completed' });

    // 3. Generate adaptive study schedule (hits /api/guest-ai/study-plan/generate) + add & complete a session
    const schedule = await guestStore.recalculateStudySchedule();
    assert.ok(schedule.studyPlanId > 0);
    const addedSession = await guestStore.addStudySession(schedule.studyPlanId, {
      subjectName: 'Operating Systems',
      dayLabel: 'Today',
      sessionDate: '2026-12-12',
      topic: 'Banker Algorithm',
      durationHours: 2,
      notes: 'Safe state detection drill',
    });
    await guestStore.updateStudySession(addedSession.session.id, {
      completed: true,
      actualHours: 2,
    });

    // 4. Update automation preferences & attendance
    await guestStore.updateAutomationPreferences({
      weakTopicThreshold: 65,
      attendanceThreshold: 80,
      customReminderDays: 4,
    });
    const attSub = await guestStore.createAttendanceSubject({
      code: 'CS302',
      name: 'Operating Systems',
      targetPercentage: 75,
    });
    await guestStore.createAttendanceRecord({
      attendanceSubjectId: attSub.subject.id,
      sessionDate: '2026-12-11',
      status: 'present',
    });

    // 5. Simulate page refresh: snapshot serialized localStorage strings and reconstruct from scratch
    const snapshot = Array.from(backingStore.entries());
    assert.ok(snapshot.length >= 2, 'Guest preferences and workspace JSON must exist in localStorage');
    backingStore.clear();
    for (const [k, v] of snapshot) {
      backingStore.set(k, v);
    }

    // Retrieve all data after simulated refresh
    const me = await guestStore.getMe();
    assert.equal(me.user.displayName, 'Aarav Sharma');
    assert.equal(me.user.dailyStudyGoalHours, 5.5);

    const tasksRes = await guestStore.listTasks();
    assert.equal(tasksRes.tasks.length, 1);
    assert.equal(tasksRes.tasks[0].title, 'Revise B+ Trees & Indexing');
    assert.equal(tasksRes.tasks[0].status, 'completed');

    const plansRes = await guestStore.listStudyPlans();
    assert.equal(plansRes.studyPlans.length, 1);
    const persistedSession = plansRes.studyPlans[0].sessions.find(
      (s) => s.topic === 'Banker Algorithm'
    );
    assert.ok(persistedSession);
    assert.equal(persistedSession.completed, true);

    const autoDash = await guestStore.getAutomationDashboard();
    assert.equal(autoDash.preferences.weakTopicThreshold, 65);
    assert.equal(autoDash.preferences.attendanceThreshold, 80);
    assert.equal(autoDash.preferences.customReminderDays, 4);

    const attOverview = await guestStore.getAttendanceOverview();
    assert.equal(attOverview.subjects.length, 1);
    assert.equal(attOverview.overallPercentage, 100);

    const analytics = await guestStore.getAnalyticsOverview();
    assert.equal(analytics.kpis.completedTasks, 1);
    assert.equal(analytics.kpis.weeklyStudyHours, 2);

    const gamification = await guestStore.getGamificationOverview();
    assert.ok(gamification.streak.totalPoints >= 35);

    // 6. Verify clearGuestWorkspaceData wipes workspace state cleanly
    await clearGuestWorkspaceData(guestId);
    const resetTasks = await guestStore.listTasks();
    assert.equal(resetTasks.tasks.length, 0);
  } finally {
    globalThis.fetch = origFetch;
    if (prevWindow === undefined) {
      delete (globalThis as { window?: unknown }).window;
    } else {
      (globalThis as { window: unknown }).window = prevWindow;
    }
    if (prevDbUrl !== undefined) process.env.DATABASE_URL = prevDbUrl;
    if (prevSqlHost !== undefined) process.env.SQL_HOST = prevSqlHost;
    await new Promise<void>((resolve, reject) =>
      server.close((err) => (err ? reject(err) : resolve()))
    );
  }
});



