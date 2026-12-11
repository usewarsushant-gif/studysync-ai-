import { apiFetch } from './api';
import { getOrCreateGuestId, loadGuestPreferences, saveGuestPreferences } from './guestSession';
import type {
  AdaptiveAnalysisResult,
  AnalyticsOverview,
  AnnouncementItem,
  AttendanceRecordItem,
  AttendanceSubjectItem,
  AutomationDashboardData,
  AutomationPreferencesItem,
  AutomationRuleItem,
  AutomationRunItem,
  CareerProfileItem,
  CodingLanguage,
  CodingMode,
  CodingQuestionItem,
  CodingSessionItem,
  ConversationItem,
  DbUser,
  DocumentItem,
  EnrollmentItem,
  ExamSyllabusItem,
  ExamTopicItem,
  GamificationOverview,
  MockTestAttemptItem,
  MockTestItem,
  NotificationItem,
  QuizAttemptItem,
  QuizItem,
  QuizResponseItem,
  ResumeAnalysisItem,
  RevisionQueueItem,
  StudyPlanItem,
  StudySessionItem,
  SubjectItem,
  SummaryIntelligenceItem,
  TaskItem,
  VoiceLogItem,
  WeeklyReportItem,
} from '../types';

const WORKSPACE_KEY_PREFIX = 'studysync_guest_workspace_v1_';
const DOCS_IDB_NAME = 'studysync_guest_docs_v1';
const DOCS_IDB_STORE = 'documents';

const DEFAULT_SUBJECTS: SubjectItem[] = [
  {
    id: 1,
    code: 'CS301',
    name: 'Database Management Systems',
    semester: 'Semester 6',
    credits: 4,
    difficulty: 'medium',
    facultyUserId: null,
    description: 'Relational algebra, SQL, normalization, transactions, indexing & B+ trees.',
  },
  {
    id: 2,
    code: 'CS302',
    name: 'Operating Systems',
    semester: 'Semester 6',
    credits: 4,
    difficulty: 'hard',
    facultyUserId: null,
    description: 'Process scheduling, deadlocks, virtual memory, paging & file systems.',
  },
  {
    id: 3,
    code: 'CS303',
    name: 'Design & Analysis of Algorithms',
    semester: 'Semester 6',
    credits: 4,
    difficulty: 'hard',
    facultyUserId: null,
    description: 'Divide and conquer, greedy, dynamic programming, graph algorithms & NP-completeness.',
  },
  {
    id: 4,
    code: 'CS304',
    name: 'Computer Networks',
    semester: 'Semester 6',
    credits: 3,
    difficulty: 'medium',
    facultyUserId: null,
    description: 'OSI/TCP-IP stack, routing protocols, congestion control & application layer.',
  },
  {
    id: 5,
    code: 'DS305',
    name: 'Machine Learning Foundations',
    semester: 'Semester 6',
    credits: 4,
    difficulty: 'medium',
    facultyUserId: null,
    description: 'Regression, classification, SVMs, clustering, dimensionality reduction & evaluation.',
  },
];

interface GuestPointEntry {
  id: number;
  points: number;
  eventType: string;
  referenceKey: string;
  description: string;
  createdAt: string;
}

interface GuestActivityEntry {
  id: number;
  actionType: string;
  entityType: string;
  summary: string;
  hoursLogged: number;
  createdAt: string;
}

interface GuestDocChunk {
  chunkId: number;
  documentId: number;
  documentTitle: string;
  pageNumber: number;
  content: string;
  embedding: number[];
}

interface GuestStoredDocument extends DocumentItem {
  rawText: string;
  chunks: GuestDocChunk[];
}

export interface GuestWorkspaceState {
  nextId: number;
  seededDemo: boolean;
  subjects: SubjectItem[];
  enrollments: EnrollmentItem[];
  announcements: AnnouncementItem[];
  tasks: TaskItem[];
  studyPlans: StudyPlanItem[];
  quizzes: QuizItem[];
  summaries: SummaryIntelligenceItem[];
  conversations: ConversationItem[];
  notifications: NotificationItem[];
  activityLogs: GuestActivityEntry[];
  pointHistory: GuestPointEntry[];
  weeklyGoalPoints: number;
  automationPreferences: AutomationPreferencesItem;
  automationRules: AutomationRuleItem[];
  automationRuns: AutomationRunItem[];
  weeklyReports: WeeklyReportItem[];
  revisionQueue: RevisionQueueItem[];
  codingSessions: CodingSessionItem[];
  codingQuestions: CodingQuestionItem[];
  voiceLogs: VoiceLogItem[];
  careerProfile: CareerProfileItem;
  resumes: ResumeAnalysisItem[];
  attendanceSubjects: Array<{
    id: number;
    userId: number;
    subjectId: number | null;
    code: string;
    name: string;
    targetPercentage: number;
    sourceType: 'manual' | 'verified';
    createdAt: string;
  }>;
  attendanceRecords: AttendanceRecordItem[];
  examSyllabi: ExamSyllabusItem[];
  mockTests: MockTestItem[];
  mockTestAttempts: MockTestAttemptItem[];
  documentsMeta: DocumentItem[];
}

const DEFAULT_BADGES = [
  {
    badgeKey: 'first_quiz',
    title: 'First Assessment',
    description: 'Complete your first adaptive quiz.',
    category: 'assessment',
    pointsBonus: 25,
    check: (ws: GuestWorkspaceState) =>
      ws.quizzes.some((q) => q.latestAttempt?.status === 'completed'),
  },
  {
    badgeKey: 'quiz_ace',
    title: 'Quiz Ace (80%+)',
    description: 'Score 80% or higher on a completed quiz.',
    category: 'mastery',
    pointsBonus: 40,
    check: (ws: GuestWorkspaceState) =>
      ws.quizzes.some(
        (q) => q.latestAttempt?.status === 'completed' && q.latestAttempt.percentage >= 80
      ),
  },
  {
    badgeKey: 'task_finisher',
    title: 'Task Finisher',
    description: 'Complete at least 3 academic tasks.',
    category: 'productivity',
    pointsBonus: 30,
    check: (ws: GuestWorkspaceState) =>
      ws.tasks.filter((t) => t.status === 'completed').length >= 3,
  },
  {
    badgeKey: 'planner_pro',
    title: 'Consistent Planner',
    description: 'Complete at least 2 scheduled study sessions.',
    category: 'planning',
    pointsBonus: 30,
    check: (ws: GuestWorkspaceState) =>
      ws.studyPlans.reduce(
        (acc, p) => acc + p.sessions.filter((s) => s.completed).length,
        0
      ) >= 2,
  },
  {
    badgeKey: 'coding_starter',
    title: 'Code Explorer',
    description: 'Solve at least 1 coding practice challenge.',
    category: 'coding',
    pointsBonus: 30,
    check: (ws: GuestWorkspaceState) => ws.codingQuestions.some((q) => q.completed),
  },
  {
    badgeKey: 'streak_3',
    title: '3-Day Momentum',
    description: 'Stay active across 3 distinct days.',
    category: 'consistency',
    pointsBonus: 35,
    check: (_ws: GuestWorkspaceState, streak: number) => streak >= 3,
  },
  {
    badgeKey: 'exam_ready',
    title: 'Exam Strategist',
    description: 'Complete a timed exam mock test.',
    category: 'exam',
    pointsBonus: 40,
    check: (ws: GuestWorkspaceState) => ws.mockTestAttempts.length >= 1,
  },
  {
    badgeKey: 'centurion',
    title: '200+ Learning Points',
    description: 'Earn 200 total learning points.',
    category: 'milestone',
    pointsBonus: 50,
    check: (ws: GuestWorkspaceState) =>
      ws.pointHistory.reduce((acc, p) => acc + p.points, 0) >= 200,
  },
];

function nowIso(): string {
  return new Date().toISOString();
}

function todayDateIso(): string {
  return new Date().toISOString().slice(0, 10);
}

function offsetDateIso(days: number): string {
  const d = new Date();
  d.setDate(d.getDate() + days);
  return d.toISOString().slice(0, 10);
}

function getStorageKey(guestId: string): string {
  return `${WORKSPACE_KEY_PREFIX}${guestId}`;
}

function createInitialWorkspace(): GuestWorkspaceState {
  const created = nowIso();
  return {
    nextId: 100,
    seededDemo: false,
    subjects: DEFAULT_SUBJECTS,
    enrollments: [],
    announcements: [],
    tasks: [],
    studyPlans: [],
    quizzes: [],
    summaries: [],
    conversations: [],
    notifications: [],
    activityLogs: [],
    pointHistory: [],
    weeklyGoalPoints: 250,
    automationPreferences: {
      id: 1,
      userId: 1,
      autoScheduleEnabled: true,
      deadlineReminderDaysJson: [3, 1],
      customReminderDays: 5,
      autoQuizEnabled: true,
      quizFrequencyDays: 3,
      weakTopicThreshold: 60,
      weeklyReportEnabled: true,
      autoPdfIntelligence: true,
      attendanceThreshold: 75,
      updatedAt: created,
    },
    automationRules: [
      {
        id: 1,
        userId: 1,
        name: 'Deadline Reminder Watch',
        description: 'Generate non-duplicate alerts for assignments due within 3 days, 1 day, or overdue.',
        triggerType: 'deadline_check',
        conditionField: 'task_incomplete',
        conditionOperator: 'eq',
        conditionValue: 'true',
        actionType: 'send_deadline_notification',
        actionConfigJson: {},
        enabled: true,
        scheduleCron: '0 */6 * * *',
        nextRunAt: null,
        lastRunAt: null,
        runCount: 0,
        createdAt: created,
        updatedAt: created,
      },
      {
        id: 2,
        userId: 1,
        name: 'Weak-Topic Adaptive Revision',
        description: 'Queue revision topics when quiz scores fall below the configured weak threshold.',
        triggerType: 'quiz_submitted',
        conditionField: 'score_below',
        conditionOperator: 'lt',
        conditionValue: '60',
        actionType: 'adaptive_revision_and_notify',
        actionConfigJson: {},
        enabled: true,
        scheduleCron: 'event',
        nextRunAt: null,
        lastRunAt: null,
        runCount: 0,
        createdAt: created,
        updatedAt: created,
      },
    ],
    automationRuns: [],
    weeklyReports: [],
    revisionQueue: [],
    codingSessions: [],
    codingQuestions: [],
    voiceLogs: [],
    careerProfile: {
      id: 1,
      userId: 1,
      targetRole: 'Full-Stack Software Engineer',
      careerInterestsJson: ['Full-Stack Web Development', 'Backend APIs', 'Cloud & AI'],
      currentSkillsJson: ['C++', 'Python', 'SQL', 'React'],
      missingSkillsJson: [],
      roadmapJson: [],
      interviewPrepJson: { technicalQuestions: [], hrQuestions: [], internshipTips: [] },
      updatedAt: created,
    },
    resumes: [],
    attendanceSubjects: [],
    attendanceRecords: [],
    examSyllabi: [],
    mockTests: [],
    mockTestAttempts: [],
    documentsMeta: [],
  };
}

function loadWorkspace(): GuestWorkspaceState {
  const guestId = getOrCreateGuestId();
  const base = createInitialWorkspace();
  if (typeof window === 'undefined' || !window.localStorage) {
    return base;
  }
  try {
    const raw = window.localStorage.getItem(getStorageKey(guestId));
    if (!raw) return base;
    const parsed = JSON.parse(raw) as Partial<GuestWorkspaceState>;
    return {
      ...base,
      ...parsed,
      subjects: parsed.subjects?.length ? parsed.subjects : base.subjects,
      automationPreferences: {
        ...base.automationPreferences,
        ...(parsed.automationPreferences ?? {}),
      },
      careerProfile: {
        ...base.careerProfile,
        ...(parsed.careerProfile ?? {}),
      },
    };
  } catch {
    return base;
  }
}

function saveWorkspace(ws: GuestWorkspaceState): GuestWorkspaceState {
  const guestId = getOrCreateGuestId();
  if (typeof window !== 'undefined' && window.localStorage) {
    try {
      window.localStorage.setItem(getStorageKey(guestId), JSON.stringify(ws));
    } catch (err) {
      console.warn('Unable to persist guest workspace to localStorage:', err);
    }
  }
  return ws;
}

function nextId(ws: GuestWorkspaceState): number {
  ws.nextId += 1;
  return ws.nextId;
}

export function clearGuestWorkspaceData(guestId: string): void {
  if (typeof window !== 'undefined' && window.localStorage) {
    window.localStorage.removeItem(getStorageKey(guestId));
    window.localStorage.removeItem(`${WORKSPACE_KEY_PREFIX}docs_${guestId}`);
  }
  if (typeof indexedDB !== 'undefined') {
    try {
      const req = indexedDB.open(DOCS_IDB_NAME, 1);
      req.onsuccess = () => {
        const db = req.result;
        if (!db.objectStoreNames.contains(DOCS_IDB_STORE)) {
          db.close();
          return;
        }
        const tx = db.transaction(DOCS_IDB_STORE, 'readwrite');
        const store = tx.objectStore(DOCS_IDB_STORE);
        const allReq = store.getAll();
        allReq.onsuccess = () => {
          for (const item of (allReq.result ?? []) as Array<{ id: number; guestId: string }>) {
            if (item.guestId === guestId) {
              store.delete(item.id);
            }
          }
        };
        tx.oncomplete = () => db.close();
      };
    } catch {
      // ignore IndexedDB cleanup errors
    }
  }
}

// --- IndexedDB Document Storage (with localStorage fallback) ---
async function openDocsDb(): Promise<IDBDatabase | null> {
  if (typeof indexedDB === 'undefined') return null;
  return new Promise((resolve) => {
    try {
      const req = indexedDB.open(DOCS_IDB_NAME, 1);
      req.onupgradeneeded = () => {
        const db = req.result;
        if (!db.objectStoreNames.contains(DOCS_IDB_STORE)) {
          db.createObjectStore(DOCS_IDB_STORE, { keyPath: 'id' });
        }
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => resolve(null);
    } catch {
      resolve(null);
    }
  });
}

async function idbGetDocuments(guestId: string): Promise<GuestStoredDocument[]> {
  const db = await openDocsDb();
  if (!db) {
    try {
      const raw = window.localStorage.getItem(`${WORKSPACE_KEY_PREFIX}docs_${guestId}`);
      return raw ? (JSON.parse(raw) as GuestStoredDocument[]) : [];
    } catch {
      return [];
    }
  }

  return new Promise((resolve) => {
    try {
      const tx = db.transaction(DOCS_IDB_STORE, 'readonly');
      const req = tx.objectStore(DOCS_IDB_STORE).getAll();
      req.onsuccess = () => {
        const all = (req.result ?? []) as Array<GuestStoredDocument & { guestId?: string }>;
        resolve(all.filter((d) => d.guestId === guestId));
      };
      req.onerror = () => resolve([]);
      tx.oncomplete = () => db.close();
    } catch {
      db.close();
      resolve([]);
    }
  });
}

async function idbSaveDocument(guestId: string, doc: GuestStoredDocument): Promise<void> {
  const db = await openDocsDb();
  if (!db) {
    try {
      const existing = await idbGetDocuments(guestId);
      const updated = [doc, ...existing.filter((d) => d.id !== doc.id)];
      window.localStorage.setItem(`${WORKSPACE_KEY_PREFIX}docs_${guestId}`, JSON.stringify(updated));
    } catch {
      // ignore quota error
    }
    return;
  }

  await new Promise<void>((resolve) => {
    try {
      const tx = db.transaction(DOCS_IDB_STORE, 'readwrite');
      tx.objectStore(DOCS_IDB_STORE).put({ ...doc, guestId });
      tx.oncomplete = () => {
        db.close();
        resolve();
      };
      tx.onerror = () => {
        db.close();
        resolve();
      };
    } catch {
      db.close();
      resolve();
    }
  });
}

async function idbDeleteDocument(guestId: string, docId: number): Promise<void> {
  const db = await openDocsDb();
  if (!db) {
    try {
      const existing = await idbGetDocuments(guestId);
      window.localStorage.setItem(
        `${WORKSPACE_KEY_PREFIX}docs_${guestId}`,
        JSON.stringify(existing.filter((d) => d.id !== docId))
      );
    } catch {
      // ignore
    }
    return;
  }

  await new Promise<void>((resolve) => {
    try {
      const tx = db.transaction(DOCS_IDB_STORE, 'readwrite');
      tx.objectStore(DOCS_IDB_STORE).delete(docId);
      tx.oncomplete = () => {
        db.close();
        resolve();
      };
      tx.onerror = () => {
        db.close();
        resolve();
      };
    } catch {
      db.close();
      resolve();
    }
  });
}

// --- Deterministic Analytics & Computations ---
function addPointEntry(
  ws: GuestWorkspaceState,
  params: { points: number; eventType: string; referenceKey: string; description: string }
): void {
  if (ws.pointHistory.some((p) => p.referenceKey === params.referenceKey)) return;
  ws.pointHistory.unshift({
    id: nextId(ws),
    points: params.points,
    eventType: params.eventType,
    referenceKey: params.referenceKey,
    description: params.description,
    createdAt: nowIso(),
  });
}

function addActivityLog(
  ws: GuestWorkspaceState,
  params: { actionType: string; entityType: string; summary: string; hoursLogged?: number }
): void {
  ws.activityLogs.unshift({
    id: nextId(ws),
    actionType: params.actionType,
    entityType: params.entityType,
    summary: params.summary,
    hoursLogged: params.hoursLogged ?? 0,
    createdAt: nowIso(),
  });
  ws.activityLogs = ws.activityLogs.slice(0, 120);
}

function addNotificationIfUnique(
  ws: GuestWorkspaceState,
  params: { category: string; title: string; message: string }
): boolean {
  const dup = ws.notifications.some(
    (n) => n.title === params.title && n.message === params.message
  );
  if (dup) return false;
  ws.notifications.unshift({
    id: nextId(ws),
    userId: 1,
    category: params.category,
    title: params.title,
    message: params.message,
    isRead: false,
    createdAt: nowIso(),
  });
  ws.notifications = ws.notifications.slice(0, 60);
  return true;
}

function computeAttendanceStats(
  records: AttendanceRecordItem[],
  targetPercentage: number
): {
  totalClasses: number;
  attendedClasses: number;
  absentClasses: number;
  manualCount: number;
  verifiedCount: number;
  percentage: number;
  shortage: boolean;
  classesNeeded: number;
} {
  const totalClasses = records.length;
  const attendedClasses = records.filter((r) => r.status === 'present').length;
  const absentClasses = totalClasses - attendedClasses;
  const manualCount = records.filter((r) => r.sourceType === 'manual').length;
  const verifiedCount = records.filter((r) => r.sourceType === 'verified').length;
  const percentage =
    totalClasses > 0 ? Number(((attendedClasses / totalClasses) * 100).toFixed(1)) : 100;
  const shortage = totalClasses > 0 && percentage < targetPercentage;

  let classesNeeded = 0;
  if (shortage && targetPercentage < 100) {
    const raw = (targetPercentage * totalClasses - 100 * attendedClasses) / (100 - targetPercentage);
    classesNeeded = Math.max(0, Math.ceil(raw));
  }

  return {
    totalClasses,
    attendedClasses,
    absentClasses,
    manualCount,
    verifiedCount,
    percentage,
    shortage,
    classesNeeded,
  };
}

function computeGuestStreak(ws: GuestWorkspaceState): number {
  const dates = new Set(ws.activityLogs.map((l) => l.createdAt.slice(0, 10)));
  if (dates.size === 0) return 0;
  let streak = 0;
  for (let i = 0; i < 60; i++) {
    const d = offsetDateIso(-i);
    if (dates.has(d)) streak += 1;
    else if (i > 0) break;
  }
  return Math.max(streak, dates.has(todayDateIso()) ? 1 : 0);
}

function computeGuestGamification(ws: GuestWorkspaceState): GamificationOverview {
  const totalPoints = ws.pointHistory.reduce((acc, p) => acc + p.points, 0);
  const weekStart = offsetDateIso(-6);
  const weeklyPoints = ws.pointHistory
    .filter((p) => p.createdAt.slice(0, 10) >= weekStart)
    .reduce((acc, p) => acc + p.points, 0);
  const level = Math.floor(totalPoints / 150) + 1;
  const currentThreshold = (level - 1) * 150;
  const nextLevelThreshold = level * 150;
  const levelProgressPct = Math.min(
    100,
    Math.round(((totalPoints - currentThreshold) / 150) * 100)
  );
  const currentStreak = computeGuestStreak(ws);

  const badges = DEFAULT_BADGES.map((b) => {
    const unlocked = b.check(ws, currentStreak);
    return {
      badgeKey: b.badgeKey,
      title: b.title,
      description: b.description,
      category: b.category,
      pointsBonus: b.pointsBonus,
      unlocked,
      earnedAt: unlocked ? nowIso() : null,
    };
  });

  const prefs = loadGuestPreferences();
  return {
    streak: {
      id: 1,
      userId: 1,
      currentStreak,
      longestStreak: currentStreak,
      lastActiveDate: ws.activityLogs[0]?.createdAt.slice(0, 10) ?? todayDateIso(),
      weeklyGoalPoints: ws.weeklyGoalPoints,
      totalPoints,
      level,
      weeklyPoints,
      nextLevelThreshold,
      levelProgressPct,
    },
    pointHistory: ws.pointHistory.slice(0, 30),
    badges,
    leaderboard: [
      {
        userId: 1,
        displayName: prefs.displayName || 'Guest Student',
        branch: prefs.branch || 'B.Tech CSE (Data Science)',
        totalPoints,
        level,
        currentStreak,
      },
    ],
  };
}

function computeGuestAdaptive(ws: GuestWorkspaceState): AdaptiveAnalysisResult {
  const subjectById = new Map(ws.subjects.map((s) => [s.id, s]));
  const targets =
    ws.enrollments.length > 0
      ? ws.enrollments
          .map((e) => ({
            subject: subjectById.get(e.subjectId),
            examDate: e.examDate,
          }))
          .filter((x): x is { subject: SubjectItem; examDate: string } => Boolean(x.subject))
      : ws.subjects.map((s) => ({ subject: s, examDate: '' }));

  const completedQuizzes = ws.quizzes.filter((q) => q.latestAttempt?.status === 'completed');

  const rawMetrics = targets.map(({ subject, examDate }) => {
    const subjQuizzes = completedQuizzes.filter(
      (q) => q.subjectId === subject.id || q.subjectName === subject.name
    );
    const avgQuizScore =
      subjQuizzes.length > 0
        ? Math.round(
            subjQuizzes.reduce((acc, q) => acc + Number(q.latestAttempt?.percentage ?? 0), 0) /
              subjQuizzes.length
          )
        : 65;

    const subjTasks = ws.tasks.filter(
      (t) => t.subjectId === subject.id || t.subjectName === subject.name
    );
    const pendingTasks = subjTasks.filter((t) => t.status === 'pending').length;
    const completedTasks = subjTasks.filter((t) => t.status === 'completed').length;
    const totalTasks = subjTasks.length;
    const taskRatio = totalTasks > 0 ? (pendingTasks / totalTasks) * 100 : 0;

    const diffWeight = subject.difficulty === 'hard' ? 85 : subject.difficulty === 'easy' ? 25 : 55;

    let daysToExam: number | null = null;
    if (examDate && /^\d{4}-\d{2}-\d{2}$/.test(examDate)) {
      const now = new Date();
      now.setHours(0, 0, 0, 0);
      const target = new Date(`${examDate}T00:00:00`);
      daysToExam = Math.round((target.getTime() - now.getTime()) / 86400000);
    }
    const urgency =
      daysToExam === null ? 25 : Math.max(10, Math.min(100, 100 - daysToExam * 4));

    const quizDeficitContribution = Number((0.5 * (100 - avgQuizScore)).toFixed(1));
    const difficultyContribution = Number((0.25 * diffWeight).toFixed(1));
    const taskLoadContribution = Number((0.15 * taskRatio).toFixed(1));
    const examUrgencyContribution = Number((0.1 * urgency).toFixed(1));
    const priorityScore = Number(
      (
        quizDeficitContribution +
        difficultyContribution +
        taskLoadContribution +
        examUrgencyContribution
      ).toFixed(1)
    );

    const studyHoursCompleted = ws.studyPlans
      .flatMap((p) => p.sessions)
      .filter((s) => s.completed && s.subjectName === subject.name)
      .reduce((acc, s) => acc + Number(s.actualHours || s.durationHours || 0), 0);

    const weakTopics = subjQuizzes
      .filter((q) => (q.latestAttempt?.percentage ?? 100) < 70)
      .map((q) => q.topic);

    const tier: 'Critical Focus' | 'Needs Practice' | 'Proficient' =
      priorityScore >= 55
        ? 'Critical Focus'
        : priorityScore >= 42
        ? 'Needs Practice'
        : 'Proficient';

    const recommendation =
      tier === 'Critical Focus'
        ? `Prioritize ${subject.name} immediately with targeted concept review and diagnostic practice.`
        : tier === 'Needs Practice'
        ? `Schedule regular problem-solving sessions for ${subject.name} to strengthen quiz consistency.`
        : `Maintain current mastery in ${subject.name} with brief weekly recall quizzes.`;

    return {
      subjectId: subject.id,
      subjectCode: subject.code,
      subjectName: subject.name,
      difficulty: subject.difficulty,
      examDate,
      daysToExam,
      quizAttemptsCount: subjQuizzes.length,
      avgQuizScore,
      pendingTasks,
      completedTasks,
      studyHoursCompleted: Number(studyHoursCompleted.toFixed(1)),
      priorityScore,
      priorityRank: 1,
      tier,
      zScore: 0,
      weakTopics,
      recommendation,
      scoreBreakdown: {
        quizDeficitContribution,
        difficultyContribution,
        taskLoadContribution,
        examUrgencyContribution,
      },
    };
  });

  const mean =
    rawMetrics.length > 0
      ? rawMetrics.reduce((acc, m) => acc + m.avgQuizScore, 0) / rawMetrics.length
      : 0;
  const variance =
    rawMetrics.length > 0
      ? rawMetrics.reduce((acc, m) => acc + Math.pow(m.avgQuizScore - mean, 2), 0) /
        rawMetrics.length
      : 0;
  const stdDev = Math.sqrt(variance);

  const sorted = rawMetrics
    .map((m) => ({
      ...m,
      zScore: stdDev > 0 ? Number(((m.avgQuizScore - mean) / stdDev).toFixed(2)) : 0,
    }))
    .sort((a, b) => b.priorityScore - a.priorityScore)
    .map((m, idx) => ({ ...m, priorityRank: idx + 1 }));

  const weakTopics = completedQuizzes
    .filter((q) => (q.latestAttempt?.percentage ?? 100) < 70)
    .map((q) => ({
      subjectName: q.subjectName,
      topic: q.topic,
      percentage: Math.round(q.latestAttempt?.percentage ?? 0),
    }));

  return {
    formula:
      'PriorityScore = 0.50 × (100 - AvgQuizScore) + 0.25 × DifficultyWeight + 0.15 × PendingTaskRatio + 0.10 × ExamUrgency',
    weights: {
      quizDeficit: 0.5,
      difficulty: 0.25,
      pendingTaskRatio: 0.15,
      examProximity: 0.1,
    },
    overallMeanScore: Math.round(mean),
    subjectRankings: sorted,
    weakTopics,
    recommendations: sorted.slice(0, 3).map((s) => s.recommendation),
    revisionSuggestions:
      weakTopics.length > 0
        ? weakTopics.slice(0, 4).map((w) => `Revise "${w.topic}" in ${w.subjectName} (${w.percentage}%).`)
        : ['Complete at least one quiz per subject so the Adaptive Learning Engine can detect topic-level gaps.'],
  };
}

function recomputeSyllabusReadinessLocal(ws: GuestWorkspaceState, syllabus: ExamSyllabusItem): ExamSyllabusItem {
  const totalTopics = syllabus.topics.length;
  const completedTopics = syllabus.topics.filter((t) => t.completed).length;
  const importantTopics = syllabus.topics.filter((t) => t.isImportant);
  const importantCompleted = importantTopics.filter((t) => t.completed).length;

  const mockAttempts = ws.mockTestAttempts.filter((a) => {
    const mt = ws.mockTests.find((m) => m.id === a.mockTestId);
    return mt?.syllabusId === syllabus.id;
  });
  const avgMock =
    mockAttempts.length > 0
      ? mockAttempts.reduce((acc, a) => acc + a.percentage, 0) / mockAttempts.length
      : 0;

  const topicPct = totalTopics > 0 ? (completedTopics / totalTopics) * 100 : 0;
  const impPct = importantTopics.length > 0 ? (importantCompleted / importantTopics.length) * 100 : topicPct;
  const readinessScore = Math.round(0.45 * topicPct + 0.35 * impPct + 0.2 * avgMock);

  syllabus.readinessScore = readinessScore;
  syllabus.readinessSummary = `Readiness ${readinessScore}% (${completedTopics}/${totalTopics} topics, ${mockAttempts.length} mock tests) — deterministic syllabus metric, not an exam outcome guarantee.`;
  return syllabus;
}

function runDeadlineAutomationLocal(ws: GuestWorkspaceState): number {
  const daysList = Array.from(
    new Set([
      ...(ws.automationPreferences.deadlineReminderDaysJson ?? [3, 1]),
      ws.automationPreferences.customReminderDays ?? 5,
    ])
  );

  const now = new Date();
  now.setHours(0, 0, 0, 0);
  let createdCount = 0;

  for (const t of ws.tasks.filter((x) => x.status === 'pending')) {
    const due = new Date(`${t.dueDate}T00:00:00`);
    const diffDays = Math.round((due.getTime() - now.getTime()) / 86400000);
    if (diffDays < 0) {
      if (
        addNotificationIfUnique(ws, {
          category: 'deadline',
          title: `Overdue Task: ${t.title}`,
          message: `"${t.title}" (${t.subjectName}) was due on ${t.dueDate}. Complete or reschedule it now.`,
        })
      ) {
        createdCount += 1;
      }
    } else if (daysList.includes(diffDays) || diffDays === 0) {
      if (
        addNotificationIfUnique(ws, {
          category: 'deadline',
          title: `Upcoming Deadline (${diffDays === 0 ? 'Today' : `${diffDays}d left`}): ${t.title}`,
          message: `"${t.title}" for ${t.subjectName} is due on ${t.dueDate}.`,
        })
      ) {
        createdCount += 1;
      }
    }
  }

  return createdCount;
}

// --- Public Guest Store Service ---
export const guestStore = {
  getMe: async (): Promise<{
    user: DbUser;
    enrollments: EnrollmentItem[];
    subjects: SubjectItem[];
    announcements: AnnouncementItem[];
  }> => {
    const ws = loadWorkspace();
    const guestId = getOrCreateGuestId();
    const prefs = loadGuestPreferences();
    return {
      user: {
        id: 1,
        uid: guestId,
        email: `${guestId}@studysync.local`,
        displayName: prefs.displayName || 'Guest Student',
        roleName: 'student',
        branch: prefs.branch || 'B.Tech CSE (Data Science)',
        semester: prefs.semester || 'Semester 6',
        college: prefs.college || 'StudySync Guest Workspace',
        dailyStudyGoalHours: prefs.dailyStudyGoalHours || 4,
        isActive: true,
        seededDemo: ws.seededDemo,
      },
      enrollments: ws.enrollments,
      subjects: ws.subjects,
      announcements: ws.announcements,
    };
  },

  updateProfile: async (payload: {
    displayName: string;
    branch: string;
    semester: string;
    college: string;
    dailyStudyGoalHours: number;
  }): Promise<{ user: DbUser }> => {
    const prefs = saveGuestPreferences({
      displayName: payload.displayName,
      branch: payload.branch,
      semester: payload.semester,
      college: payload.college,
      dailyStudyGoalHours: payload.dailyStudyGoalHours,
    });
    const guestId = getOrCreateGuestId();
    const ws = loadWorkspace();
    return {
      user: {
        id: 1,
        uid: guestId,
        email: `${guestId}@studysync.local`,
        displayName: prefs.displayName,
        roleName: 'student',
        branch: prefs.branch,
        semester: prefs.semester,
        college: prefs.college,
        dailyStudyGoalHours: prefs.dailyStudyGoalHours,
        isActive: true,
        seededDemo: ws.seededDemo,
      },
    };
  },

  upsertEnrollment: async (payload: {
    subjectId: number;
    examDate: string;
    targetGrade?: string;
  }): Promise<{ enrollment: EnrollmentItem }> => {
    const ws = loadWorkspace();
    const subj = ws.subjects.find((s) => s.id === payload.subjectId);
    if (!subj) throw new Error('Subject not found.');

    const existing = ws.enrollments.find((e) => e.subjectId === payload.subjectId);
    let enrollment: EnrollmentItem;
    if (existing) {
      existing.examDate = payload.examDate;
      existing.targetGrade = payload.targetGrade ?? existing.targetGrade;
      enrollment = existing;
    } else {
      enrollment = {
        id: nextId(ws),
        subjectId: subj.id,
        examDate: payload.examDate,
        targetGrade: payload.targetGrade ?? 'A',
        code: subj.code,
        name: subj.name,
        difficulty: subj.difficulty,
        credits: subj.credits,
      };
      ws.enrollments.push(enrollment);
    }
    saveWorkspace(ws);
    return { enrollment };
  },

  deleteEnrollment: async (subjectId: number): Promise<{ ok: boolean }> => {
    const ws = loadWorkspace();
    ws.enrollments = ws.enrollments.filter((e) => e.subjectId !== subjectId);
    saveWorkspace(ws);
    return { ok: true };
  },

  seedDemo: async (): Promise<{ ok: boolean; message: string }> => {
    const ws = loadWorkspace();
    if (!ws.seededDemo) {
      ws.enrollments = ws.subjects.slice(0, 4).map((s, idx) => ({
        id: nextId(ws),
        subjectId: s.id,
        examDate: offsetDateIso(10 + idx * 4),
        targetGrade: 'A',
        code: s.code,
        name: s.name,
        difficulty: s.difficulty,
        credits: s.credits,
      }));
      if (ws.tasks.length === 0) {
        ws.tasks.push(
          {
            id: nextId(ws),
            userId: 1,
            subjectId: 2,
            assignmentId: null,
            subjectName: 'Operating Systems',
            title: 'Banker Algorithm & Deadlock Avoidance Sheet',
            description: 'Solve 5 safe-sequence state matrices.',
            dueDate: offsetDateIso(2),
            priority: 'high',
            status: 'pending',
            createdAt: nowIso(),
          },
          {
            id: nextId(ws),
            userId: 1,
            subjectId: 1,
            assignmentId: null,
            subjectName: 'Database Management Systems',
            title: 'BCNF Normalization Case Study',
            description: 'Decompose functional dependencies cleanly.',
            dueDate: offsetDateIso(4),
            priority: 'medium',
            status: 'completed',
            createdAt: nowIso(),
          }
        );
      }
      addActivityLog(ws, {
        actionType: 'study_session',
        entityType: 'study_log',
        summary: 'Studied Operating Systems (2h) — Process Synchronization & Deadlocks',
        hoursLogged: 2,
      });
      addPointEntry(ws, {
        points: 30,
        eventType: 'demo_seed',
        referenceKey: 'demo_workspace_init',
        description: 'Initialized demonstration academic dataset in browser storage',
      });
      ws.seededDemo = true;
      saveWorkspace(ws);
    }
    return { ok: true, message: 'Demonstration academic dataset loaded into local storage.' };
  },

  // --- Tasks ---
  listTasks: async (): Promise<{ tasks: TaskItem[] }> => {
    const ws = loadWorkspace();
    return {
      tasks: [...ws.tasks].sort((a, b) => a.dueDate.localeCompare(b.dueDate)),
    };
  },

  createTask: async (payload: {
    title: string;
    subjectId?: number | null;
    subjectName: string;
    description?: string;
    dueDate: string;
    priority: 'low' | 'medium' | 'high';
  }): Promise<{ task: TaskItem }> => {
    const ws = loadWorkspace();
    const task: TaskItem = {
      id: nextId(ws),
      userId: 1,
      subjectId: payload.subjectId ?? null,
      assignmentId: null,
      subjectName: payload.subjectName,
      title: payload.title,
      description: payload.description ?? '',
      dueDate: payload.dueDate,
      priority: payload.priority,
      status: 'pending',
      createdAt: nowIso(),
    };
    ws.tasks.push(task);
    saveWorkspace(ws);
    return { task };
  },

  updateTask: async (
    taskId: number,
    payload: Partial<{
      title: string;
      subjectName: string;
      description: string;
      dueDate: string;
      priority: 'low' | 'medium' | 'high';
      status: 'pending' | 'completed';
    }>
  ): Promise<{ task: TaskItem }> => {
    const ws = loadWorkspace();
    const idx = ws.tasks.findIndex((t) => t.id === taskId);
    if (idx === -1) throw new Error('Task not found.');
    const prevStatus = ws.tasks[idx].status;
    const updated: TaskItem = { ...ws.tasks[idx], ...payload };
    ws.tasks[idx] = updated;

    if (payload.status === 'completed' && prevStatus !== 'completed') {
      addActivityLog(ws, {
        actionType: 'task_completed',
        entityType: 'task',
        summary: `Completed task: ${updated.title}`,
      });
      addPointEntry(ws, {
        points: 20,
        eventType: 'task_completed',
        referenceKey: `task_${taskId}`,
        description: `Completed task: ${updated.title}`,
      });
    }

    saveWorkspace(ws);
    return { task: updated };
  },

  deleteTask: async (taskId: number): Promise<{ ok: boolean }> => {
    const ws = loadWorkspace();
    ws.tasks = ws.tasks.filter((t) => t.id !== taskId);
    saveWorkspace(ws);
    return { ok: true };
  },

  listAssignments: async () => ({ assignments: [] }),

  // --- Analytics & Adaptive Engine ---
  getAdaptiveAnalysis: async (): Promise<AdaptiveAnalysisResult> => {
    const ws = loadWorkspace();
    return computeGuestAdaptive(ws);
  },

  getAnalyticsOverview: async (): Promise<AnalyticsOverview> => {
    const ws = loadWorkspace();
    const adaptive = computeGuestAdaptive(ws);
    const gamification = computeGuestGamification(ws);

    const pendingTasks = ws.tasks.filter((t) => t.status === 'pending').length;
    const completedTasks = ws.tasks.filter((t) => t.status === 'completed').length;

    const weeklyStudy: Array<{ date: string; day: string; hours: number }> = [];
    for (let i = 6; i >= 0; i--) {
      const d = new Date();
      d.setDate(d.getDate() - i);
      const iso = d.toISOString().slice(0, 10);
      const day = d.toLocaleDateString('en-US', { weekday: 'short' });
      const hours = ws.activityLogs
        .filter((l) => l.createdAt.slice(0, 10) === iso)
        .reduce((acc, l) => acc + Number(l.hoursLogged || 0), 0);
      weeklyStudy.push({ date: iso, day, hours: Number(hours.toFixed(2)) });
    }
    const weeklyStudyHours = Number(weeklyStudy.reduce((acc, d) => acc + d.hours, 0).toFixed(1));

    const completedQuizzes = ws.quizzes.filter((q) => q.latestAttempt?.status === 'completed');
    const quizTrend = completedQuizzes
      .slice(0, 10)
      .reverse()
      .map((q) => ({
        topic: q.topic,
        subject: q.subjectName,
        percentage: Math.round(q.latestAttempt?.percentage ?? 0),
        score: q.latestAttempt?.score ?? 0,
        totalQuestions: q.totalQuestions,
      }));
    const avgQuizScore =
      completedQuizzes.length > 0
        ? Math.round(
            completedQuizzes.reduce((acc, q) => acc + Number(q.latestAttempt?.percentage ?? 0), 0) /
              completedQuizzes.length
          )
        : 0;

    const subjectSummaries = ws.attendanceSubjects.map((sub) => ({
      id: sub.id,
      subjectName: sub.name,
      subjectCode: sub.code,
      targetPercentage: sub.targetPercentage,
      ...computeAttendanceStats(
        ws.attendanceRecords.filter((r) => r.attendanceSubjectId === sub.id),
        sub.targetPercentage
      ),
    }));
    const withClasses = subjectSummaries.filter((s) => s.totalClasses > 0);
    const avgAttendancePct =
      withClasses.length > 0
        ? Number(
            (withClasses.reduce((acc, s) => acc + s.percentage, 0) / withClasses.length).toFixed(1)
          )
        : 0;

    const syllabiWithDates = ws.examSyllabi.filter((s) => Boolean(s.examDate));
    const avgReadinessScore =
      ws.examSyllabi.length > 0
        ? Number(
            (
              ws.examSyllabi.reduce((acc, s) => acc + Number(s.readinessScore || 0), 0) /
              ws.examSyllabi.length
            ).toFixed(1)
          )
        : 0;

    return {
      kpis: {
        totalSubjects: ws.enrollments.length,
        totalDocuments: ws.documentsMeta.length,
        pendingTasks,
        completedTasks,
        weeklyStudyHours,
        avgQuizScore,
        completedQuizzes: completedQuizzes.length,
      },
      weeklyStudy,
      quizTrend,
      taskBreakdown: [
        { name: 'Completed', value: completedTasks },
        { name: 'Pending', value: pendingTasks },
      ],
      subjectPerformance: adaptive.subjectRankings.map((s) => ({
        subject: s.subjectCode || s.subjectName,
        subjectName: s.subjectName,
        avgQuizScore: s.avgQuizScore,
        priorityScore: s.priorityScore,
        studyHours: s.studyHoursCompleted,
        tier: s.tier,
      })),
      recentActivities: ws.activityLogs.slice(0, 10),
      adaptive,
      attendance: {
        avgPercentage: avgAttendancePct,
        totalSubjects: ws.attendanceSubjects.length,
        shortageSubjectsCount: subjectSummaries.filter((s) => s.shortage).length,
        subjectSummaries: subjectSummaries.slice(0, 4),
      },
      gamification: {
        totalPoints: gamification.streak.totalPoints,
        level: gamification.streak.level,
        currentStreak: gamification.streak.currentStreak,
        longestStreak: gamification.streak.longestStreak,
        weeklyPoints: gamification.streak.weeklyPoints,
        weeklyGoalPoints: gamification.streak.weeklyGoalPoints,
        badgesUnlockedCount: gamification.badges.filter((b) => b.unlocked).length,
        totalBadgesCount: gamification.badges.length,
      },
      career: {
        targetRole: ws.careerProfile.targetRole || 'Not set yet',
        matchScore: ws.resumes[0]?.matchScore ?? 0,
        skillsCount: ws.careerProfile.currentSkillsJson.length,
        missingSkillsCount: ws.careerProfile.missingSkillsJson.length,
        resumesCount: ws.resumes.length,
      },
      coding: {
        sessionsCount: ws.codingSessions.length,
        practiceTotal: ws.codingQuestions.length,
        practiceSolved: ws.codingQuestions.filter((q) => q.completed).length,
        recentLanguage: ws.codingSessions[0]?.language ?? null,
      },
      examPrep: {
        syllabiCount: ws.examSyllabi.length,
        avgReadinessScore,
        nearestExam: syllabiWithDates[0]
          ? {
              subjectName: syllabiWithDates[0].subjectName,
              examDate: syllabiWithDates[0].examDate,
              readinessScore: syllabiWithDates[0].readinessScore,
            }
          : null,
      },
      recentAutomationRuns: ws.automationRuns.slice(0, 5),
    };
  },

  logStudyHours: async (payload: { subjectName: string; hours: number; notes?: string }) => {
    const ws = loadWorkspace();
    addActivityLog(ws, {
      actionType: 'study_session',
      entityType: 'study_log',
      summary: `Studied ${payload.subjectName} (${payload.hours}h)${
        payload.notes ? ` — ${payload.notes}` : ''
      }`,
      hoursLogged: payload.hours,
    });
    saveWorkspace(ws);
    return { log: ws.activityLogs[0] };
  },

  // --- Notifications ---
  listNotifications: async (): Promise<{ notifications: NotificationItem[] }> => {
    const ws = loadWorkspace();
    return { notifications: ws.notifications };
  },

  markNotificationRead: async (id: number): Promise<{ notification: NotificationItem }> => {
    const ws = loadWorkspace();
    const target = ws.notifications.find((n) => n.id === id);
    if (!target) throw new Error('Notification not found.');
    target.isRead = true;
    saveWorkspace(ws);
    return { notification: target };
  },

  markAllNotificationsRead: async (): Promise<{ ok: boolean }> => {
    const ws = loadWorkspace();
    ws.notifications = ws.notifications.map((n) => ({ ...n, isRead: true }));
    saveWorkspace(ws);
    return { ok: true };
  },

  runAutomation: async (): Promise<{ createdCount: number }> => {
    const ws = loadWorkspace();
    const createdCount = runDeadlineAutomationLocal(ws);
    saveWorkspace(ws);
    return { createdCount };
  },

  // --- Quizzes (Gemini AI + LocalStorage) ---
  listQuizzes: async (): Promise<{ quizzes: QuizItem[] }> => {
    const ws = loadWorkspace();
    return { quizzes: ws.quizzes };
  },

  generateQuiz: async (payload: {
    subjectId?: number | null;
    subjectName: string;
    topic: string;
    difficulty: 'easy' | 'medium' | 'hard';
    questionCount: number;
    timeLimitMinutes: number;
  }): Promise<{ quiz: QuizItem }> => {
    const aiRes = await apiFetch<{
      questions: Array<{
        questionText: string;
        optionsJson: string[];
        correctIndex: number;
        explanation: string;
      }>;
    }>('/api/guest-ai/quiz/generate', {
      method: 'POST',
      body: JSON.stringify({
        subjectName: payload.subjectName,
        topic: payload.topic,
        difficulty: payload.difficulty,
        questionCount: payload.questionCount,
      }),
    });

    const ws = loadWorkspace();
    const quizId = nextId(ws);
    const attemptId = nextId(ws);
    const questions = aiRes.questions.map((q, idx) => ({
      id: nextId(ws),
      quizId,
      questionIndex: idx,
      questionText: q.questionText,
      optionsJson: q.optionsJson,
      correctIndex: q.correctIndex,
      explanation: q.explanation,
    }));

    const latestAttempt: QuizAttemptItem = {
      id: attemptId,
      quizId,
      userId: 1,
      score: 0,
      totalQuestions: questions.length,
      percentage: 0,
      timeTakenSeconds: 0,
      status: 'in_progress',
      startedAt: nowIso(),
      completedAt: null,
    };

    const quiz: QuizItem = {
      id: quizId,
      userId: 1,
      subjectId: payload.subjectId ?? null,
      subjectName: payload.subjectName,
      topic: payload.topic,
      difficulty: payload.difficulty,
      totalQuestions: questions.length,
      timeLimitMinutes: payload.timeLimitMinutes,
      createdAt: nowIso(),
      questions,
      latestAttempt,
      responses: [],
    };

    ws.quizzes.unshift(quiz);
    saveWorkspace(ws);
    return { quiz };
  },

  submitQuiz: async (
    attemptId: number,
    payload: {
      answers: Array<{ questionId: number; selectedIndex: number }>;
      timeTakenSeconds: number;
    }
  ): Promise<{ attempt: QuizAttemptItem; responses: QuizResponseItem[] }> => {
    const ws = loadWorkspace();
    const quiz = ws.quizzes.find((q) => q.latestAttempt?.id === attemptId);
    if (!quiz || !quiz.latestAttempt) throw new Error('Quiz attempt not found.');
    if (quiz.latestAttempt.status === 'completed') {
      throw new Error('Quiz attempt already submitted.');
    }

    const answerMap = new Map(payload.answers.map((a) => [a.questionId, a.selectedIndex]));
    let score = 0;
    const responses: QuizResponseItem[] = quiz.questions.map((q) => {
      const selected = answerMap.get(q.id) ?? -1;
      const isCorrect = selected === q.correctIndex;
      if (isCorrect) score += 1;
      return {
        attemptId,
        questionId: q.id,
        selectedIndex: selected,
        isCorrect,
      };
    });

    const percentage =
      quiz.questions.length > 0 ? Math.round((score / quiz.questions.length) * 100) : 0;

    const updatedAttempt: QuizAttemptItem = {
      ...quiz.latestAttempt,
      score,
      percentage,
      timeTakenSeconds: payload.timeTakenSeconds,
      status: 'completed',
      completedAt: nowIso(),
    };
    quiz.latestAttempt = updatedAttempt;
    quiz.responses = responses;

    addActivityLog(ws, {
      actionType: 'quiz_completed',
      entityType: 'quiz_attempt',
      summary: `Completed "${quiz.topic}" (${score}/${quiz.questions.length} · ${percentage}%)`,
    });
    addPointEntry(ws, {
      points: percentage >= 80 ? 50 : 30,
      eventType: 'quiz_completed',
      referenceKey: `quiz_attempt_${attemptId}`,
      description: `Completed quiz "${quiz.topic}" (${percentage}%)`,
    });

    if (percentage < (ws.automationPreferences.weakTopicThreshold || 60)) {
      const existingRev = ws.revisionQueue.find(
        (r) =>
          r.subjectName.toLowerCase() === quiz.subjectName.toLowerCase() &&
          r.topic.toLowerCase() === quiz.topic.toLowerCase()
      );
      if (existingRev) {
        existingRev.latestScore = percentage;
        existingRev.failureStreak += 1;
        existingRev.priorityScore = Math.min(100, existingRev.priorityScore + 15);
        existingRev.status = 'pending';
        existingRev.updatedAt = nowIso();
      } else {
        ws.revisionQueue.unshift({
          id: nextId(ws),
          userId: 1,
          subjectId: quiz.subjectId,
          subjectName: quiz.subjectName,
          topic: quiz.topic,
          latestScore: percentage,
          failureStreak: 1,
          priorityScore: Math.max(50, 100 - percentage),
          status: 'pending',
          sourceQuizId: quiz.id,
          createdAt: nowIso(),
          updatedAt: nowIso(),
        });
      }
      addNotificationIfUnique(ws, {
        category: 'revision',
        title: `Revision Queued: ${quiz.topic}`,
        message: `Scored ${percentage}% in ${quiz.subjectName} — added to your adaptive revision queue.`,
      });
    }

    saveWorkspace(ws);
    return { attempt: updatedAttempt, responses };
  },

  deleteQuiz: async (quizId: number): Promise<{ ok: boolean }> => {
    const ws = loadWorkspace();
    ws.quizzes = ws.quizzes.filter((q) => q.id !== quizId);
    saveWorkspace(ws);
    return { ok: true };
  },

  // --- Study Plans (Gemini AI + LocalStorage) ---
  listStudyPlans: async (): Promise<{ studyPlans: StudyPlanItem[] }> => {
    const ws = loadWorkspace();
    return { studyPlans: ws.studyPlans };
  },

  generateStudyPlan: async (payload: {
    title: string;
    dailyHours: number;
    daysCount: number;
    focusNotes?: string;
    subjectsInput: Array<{
      subjectName: string;
      examDate: string;
      difficulty: 'easy' | 'medium' | 'hard';
      pendingTopics?: string;
    }>;
  }): Promise<{ studyPlan: StudyPlanItem }> => {
    const ws = loadWorkspace();
    const adaptive = computeGuestAdaptive(ws);
    const weakSummary = adaptive.subjectRankings
      .slice(0, 3)
      .map((s) => `${s.subjectName}: Priority ${s.priorityScore} (${s.tier}, Avg Quiz ${s.avgQuizScore}%)`)
      .join('; ');

    const aiRes = await apiFetch<{
      sessions: Array<{
        subjectName: string;
        dayLabel: string;
        sessionDate: string;
        topic: string;
        durationHours: number;
        sessionType: string;
        breakSuggestion: string;
        priorityRank: number;
        notes: string;
      }>;
    }>('/api/guest-ai/study-plan/generate', {
      method: 'POST',
      body: JSON.stringify({
        ...payload,
        weakSummary,
      }),
    });

    const planId = nextId(ws);
    const subjectIdByName = new Map(ws.subjects.map((s) => [s.name.toLowerCase(), s.id]));
    const sessions: StudySessionItem[] = aiRes.sessions.map((s) => ({
      id: nextId(ws),
      studyPlanId: planId,
      subjectId: subjectIdByName.get(s.subjectName.toLowerCase()) ?? null,
      subjectName: s.subjectName,
      dayLabel: s.dayLabel,
      sessionDate: s.sessionDate,
      topic: s.topic,
      durationHours: s.durationHours,
      actualHours: 0,
      sessionType: s.sessionType,
      breakSuggestion: s.breakSuggestion,
      priorityRank: s.priorityRank,
      completed: false,
      notes: s.notes,
    }));

    const studyPlan: StudyPlanItem = {
      id: planId,
      userId: 1,
      title: payload.title,
      dailyHours: payload.dailyHours,
      daysCount: payload.daysCount,
      focusNotes: payload.focusNotes || `Adaptive priority: ${weakSummary}`,
      createdAt: nowIso(),
      sessions,
    };

    ws.studyPlans.unshift(studyPlan);
    saveWorkspace(ws);
    return { studyPlan };
  },

  updateStudySession: async (
    sessionId: number,
    payload: {
      completed?: boolean;
      actualHours?: number;
      topic?: string;
      durationHours?: number;
      notes?: string;
    }
  ): Promise<{ session: StudySessionItem }> => {
    const ws = loadWorkspace();
    let found: StudySessionItem | null = null;
    for (const plan of ws.studyPlans) {
      const target = plan.sessions.find((s) => s.id === sessionId);
      if (target) {
        const wasCompleted = target.completed;
        Object.assign(target, payload);
        found = target;
        if (payload.completed === true && !wasCompleted) {
          const hours = payload.actualHours ?? target.durationHours;
          addActivityLog(ws, {
            actionType: 'study_session',
            entityType: 'study_session',
            summary: `Completed study session: ${target.subjectName} — ${target.topic}`,
            hoursLogged: hours,
          });
          addPointEntry(ws, {
            points: 20,
            eventType: 'study_session',
            referenceKey: `study_session_${target.id}`,
            description: `Completed study session: ${target.subjectName} — ${target.topic}`,
          });
        }
        break;
      }
    }
    if (!found) throw new Error('Study session not found.');
    saveWorkspace(ws);
    return { session: found };
  },

  addStudySession: async (
    planId: number,
    payload: {
      subjectName: string;
      dayLabel: string;
      sessionDate: string;
      topic: string;
      durationHours: number;
      notes?: string;
    }
  ): Promise<{ session: StudySessionItem }> => {
    const ws = loadWorkspace();
    const plan = ws.studyPlans.find((p) => p.id === planId);
    if (!plan) throw new Error('Study plan not found.');
    const session: StudySessionItem = {
      id: nextId(ws),
      studyPlanId: planId,
      subjectId: null,
      subjectName: payload.subjectName,
      dayLabel: payload.dayLabel,
      sessionDate: payload.sessionDate,
      topic: payload.topic,
      durationHours: payload.durationHours,
      actualHours: 0,
      sessionType: 'Custom Session',
      breakSuggestion: '10-min break after 50 mins',
      priorityRank: 2,
      completed: false,
      notes: payload.notes ?? '',
    };
    plan.sessions.push(session);
    saveWorkspace(ws);
    return { session };
  },

  deleteStudyPlan: async (planId: number): Promise<{ ok: boolean }> => {
    const ws = loadWorkspace();
    ws.studyPlans = ws.studyPlans.filter((p) => p.id !== planId);
    saveWorkspace(ws);
    return { ok: true };
  },

  // --- Documents, Summaries, and RAG (IndexedDB + Gemini AI) ---
  listDocuments: async (): Promise<{ documents: DocumentItem[] }> => {
    const guestId = getOrCreateGuestId();
    const docs = await idbGetDocuments(guestId);
    return {
      documents: docs.map(({ rawText: _r, chunks: _c, ...meta }) => meta),
    };
  },

  uploadDocument: async (formData: FormData): Promise<{ document: DocumentItem; chunkCount: number }> => {
    const aiRes = await apiFetch<{
      title: string;
      fileName: string;
      fileSizeBytes: number;
      pageCount: number;
      rawText: string;
      chunks: Array<{
        chunkIndex: number;
        pageNumber: number;
        content: string;
        embedding: number[];
      }>;
    }>('/api/guest-ai/pdf/extract-and-embed', {
      method: 'POST',
      body: formData,
    });

    const guestId = getOrCreateGuestId();
    const ws = loadWorkspace();
    const docId = nextId(ws);
    const subjectIdRaw = formData.get('subjectId');
    const subjectId = subjectIdRaw ? Number(subjectIdRaw) : null;
    const subj = ws.subjects.find((s) => s.id === subjectId);

    const docMeta: DocumentItem = {
      id: docId,
      userId: 1,
      subjectId: Number.isInteger(subjectId) && (subjectId ?? 0) > 0 ? subjectId : null,
      title: aiRes.title,
      fileName: aiRes.fileName,
      fileSizeBytes: aiRes.fileSizeBytes,
      pageCount: aiRes.pageCount,
      scope: 'private',
      createdAt: nowIso(),
      subjectName: subj?.name ?? null,
    };

    const storedDoc: GuestStoredDocument = {
      ...docMeta,
      rawText: aiRes.rawText,
      chunks: aiRes.chunks.map((c, idx) => ({
        chunkId: idx + 1,
        documentId: docId,
        documentTitle: aiRes.title,
        pageNumber: c.pageNumber,
        content: c.content,
        embedding: c.embedding,
      })),
    };

    await idbSaveDocument(guestId, storedDoc);
    ws.documentsMeta.unshift(docMeta);
    addActivityLog(ws, {
      actionType: 'pdf_uploaded',
      entityType: 'document',
      summary: `Uploaded and indexed "${docMeta.title}" (${storedDoc.chunks.length} semantic chunks)`,
    });
    saveWorkspace(ws);
    return { document: docMeta, chunkCount: storedDoc.chunks.length };
  },

  searchDocument: async (documentId: number, query: string) => {
    const guestId = getOrCreateGuestId();
    const docs = await idbGetDocuments(guestId);
    const doc = docs.find((d) => d.id === documentId);
    if (!doc) throw new Error('Document not found.');
    const lower = query.toLowerCase();
    const matches = doc.chunks
      .filter((c) => c.content.toLowerCase().includes(lower))
      .slice(0, 20)
      .map((c) => ({
        chunkId: c.chunkId,
        pageNumber: c.pageNumber,
        content: c.content,
      }));
    return { matches };
  },

  deleteDocument: async (documentId: number): Promise<{ ok: boolean }> => {
    const guestId = getOrCreateGuestId();
    await idbDeleteDocument(guestId, documentId);
    const ws = loadWorkspace();
    ws.documentsMeta = ws.documentsMeta.filter((d) => d.id !== documentId);
    ws.summaries = ws.summaries.filter((s) => s.documentId !== documentId);
    saveWorkspace(ws);
    return { ok: true };
  },

  listConversations: async (): Promise<{ conversations: ConversationItem[] }> => {
    const ws = loadWorkspace();
    return { conversations: ws.conversations };
  },

  sendRagChat: async (payload: {
    conversationId?: number | null;
    documentId?: number | null;
    subjectId?: number | null;
    question: string;
  }) => {
    const guestId = getOrCreateGuestId();
    const docs = await idbGetDocuments(guestId);
    const targetDocs = payload.documentId
      ? docs.filter((d) => d.id === payload.documentId)
      : docs;
    const allChunks = targetDocs.flatMap((d) => d.chunks).slice(0, 240);

    const ws = loadWorkspace();
    let conv = payload.conversationId
      ? ws.conversations.find((c) => c.id === payload.conversationId)
      : undefined;

    if (!conv) {
      const convId = nextId(ws);
      conv = {
        id: convId,
        userId: 1,
        subjectId: payload.subjectId ?? null,
        title:
          payload.question.length > 60
            ? `${payload.question.slice(0, 57)}...`
            : payload.question,
        mode: 'rag',
        createdAt: nowIso(),
        updatedAt: nowIso(),
        messages: [],
      };
      ws.conversations.unshift(conv);
    }

    const history = conv.messages.slice(-6).map((m) => ({
      role: m.role,
      content: m.content,
    }));

    const aiRes = await apiFetch<{
      answer: string;
      citations: ConversationItem['messages'][number]['citationsJson'];
      sufficientContext: boolean;
      followUpQuestions: string[];
    }>('/api/guest-ai/rag/chat', {
      method: 'POST',
      body: JSON.stringify({
        question: payload.question,
        history,
        chunks: allChunks,
      }),
    });

    const userMsg: ConversationItem['messages'][number] = {
      id: nextId(ws),
      conversationId: conv.id,
      role: 'user',
      content: payload.question,
      citationsJson: [],
      sufficientContext: true,
      createdAt: nowIso(),
    };
    const assistantMsg: ConversationItem['messages'][number] = {
      id: nextId(ws),
      conversationId: conv.id,
      role: 'assistant',
      content: aiRes.answer,
      citationsJson: aiRes.citations,
      sufficientContext: aiRes.sufficientContext,
      createdAt: nowIso(),
    };
    conv.messages.push(userMsg, assistantMsg);
    conv.updatedAt = nowIso();

    addActivityLog(ws, {
      actionType: 'rag_query',
      entityType: 'conversation',
      summary: `Asked RAG Assistant: "${payload.question.slice(0, 80)}"`,
    });
    saveWorkspace(ws);

    return {
      conversationId: conv.id,
      message: assistantMsg,
      followUpQuestions: aiRes.followUpQuestions,
    };
  },

  deleteConversation: async (conversationId: number): Promise<{ ok: boolean }> => {
    const ws = loadWorkspace();
    ws.conversations = ws.conversations.filter((c) => c.id !== conversationId);
    saveWorkspace(ws);
    return { ok: true };
  },

  listSummaries: async (): Promise<{ summaries: SummaryIntelligenceItem[] }> => {
    const ws = loadWorkspace();
    return { summaries: ws.summaries };
  },

  generateSummary: async (documentId: number): Promise<{ summary: SummaryIntelligenceItem }> => {
    const guestId = getOrCreateGuestId();
    const docs = await idbGetDocuments(guestId);
    const doc = docs.find((d) => d.id === documentId);
    if (!doc) throw new Error('Document not found in local workspace.');

    const aiRes = await apiFetch<{
      chapterSummariesJson: Array<{ chapter: string; summary: string }>;
      importantTopicsJson: string[];
      keyDefinitionsJson: Array<{ term: string; definition: string }>;
      revisionNotes: string;
      qaSetJson: Array<{ question: string; answer: string }>;
      importantConceptsJson: string[];
    }>('/api/guest-ai/pdf/summarize', {
      method: 'POST',
      body: JSON.stringify({
        documentTitle: doc.title,
        pageCount: doc.pageCount,
        rawText: doc.rawText,
      }),
    });

    const ws = loadWorkspace();
    const summary: SummaryIntelligenceItem = {
      id: nextId(ws),
      documentId: doc.id,
      documentTitle: doc.title,
      fileName: doc.fileName,
      pageCount: doc.pageCount,
      chapterSummariesJson: aiRes.chapterSummariesJson,
      importantTopicsJson: aiRes.importantTopicsJson,
      keyDefinitionsJson: aiRes.keyDefinitionsJson,
      revisionNotes: aiRes.revisionNotes,
      qaSetJson: aiRes.qaSetJson,
      importantConceptsJson: aiRes.importantConceptsJson,
      createdAt: nowIso(),
    };

    ws.summaries.unshift(summary);
    saveWorkspace(ws);
    return { summary };
  },

  // --- Automation Engine & Revision Queue ---
  getAutomationDashboard: async (): Promise<AutomationDashboardData> => {
    const ws = loadWorkspace();
    const pendingRevisions = ws.revisionQueue.filter((r) => r.status !== 'completed').length;
    const completedRuns = ws.automationRuns.filter((r) => r.status === 'completed').length;
    const failedRuns = ws.automationRuns.filter((r) => r.status === 'failed').length;
    return {
      preferences: ws.automationPreferences,
      rules: ws.automationRules,
      runs: ws.automationRuns,
      stats: {
        activeRules: ws.automationRules.filter((r) => r.enabled).length,
        totalRules: ws.automationRules.length,
        completedRuns,
        failedRuns,
        pendingRevisions,
      },
      upcomingActions: ws.automationRules
        .filter((r) => r.enabled)
        .map((r) => ({
          ruleId: r.id,
          ruleName: r.name,
          triggerType: r.triggerType,
          actionType: r.actionType,
          scheduleCron: r.scheduleCron,
          mode: r.scheduleCron === 'event' ? 'Event-driven' : 'Scheduled',
          nextRunAt: r.nextRunAt,
          lastRunAt: r.lastRunAt,
        })),
      weeklyReports: ws.weeklyReports,
      revisionQueue: ws.revisionQueue,
    };
  },

  createAutomationRule: async (payload: {
    name: string;
    description?: string;
    triggerType: string;
    conditionField: string;
    conditionOperator: 'lt' | 'lte' | 'eq';
    conditionValue: string;
    actionType: string;
    scheduleCron?: string;
    enabled?: boolean;
  }): Promise<{ rule: AutomationRuleItem }> => {
    const ws = loadWorkspace();
    const created = nowIso();
    const rule: AutomationRuleItem = {
      id: nextId(ws),
      userId: 1,
      name: payload.name,
      description: payload.description ?? '',
      triggerType: payload.triggerType,
      conditionField: payload.conditionField,
      conditionOperator: payload.conditionOperator,
      conditionValue: payload.conditionValue,
      actionType: payload.actionType,
      actionConfigJson: {},
      enabled: payload.enabled ?? true,
      scheduleCron: payload.scheduleCron ?? '0 */6 * * *',
      nextRunAt: null,
      lastRunAt: null,
      runCount: 0,
      createdAt: created,
      updatedAt: created,
    };
    ws.automationRules.unshift(rule);
    saveWorkspace(ws);
    return { rule };
  },

  updateAutomationRule: async (
    ruleId: number,
    payload: Partial<{
      name: string;
      description: string;
      enabled: boolean;
      conditionValue: string;
    }>
  ): Promise<{ rule: AutomationRuleItem }> => {
    const ws = loadWorkspace();
    const rule = ws.automationRules.find((r) => r.id === ruleId);
    if (!rule) throw new Error('Automation rule not found.');
    Object.assign(rule, payload, { updatedAt: nowIso() });
    saveWorkspace(ws);
    return { rule };
  },

  deleteAutomationRule: async (ruleId: number): Promise<{ ok: boolean }> => {
    const ws = loadWorkspace();
    ws.automationRules = ws.automationRules.filter((r) => r.id !== ruleId);
    saveWorkspace(ws);
    return { ok: true };
  },

  executeAutomationRule: async (ruleId: number) => {
    const ws = loadWorkspace();
    const rule = ws.automationRules.find((r) => r.id === ruleId);
    if (!rule) throw new Error('Automation rule not found.');
    const createdNotifs = runDeadlineAutomationLocal(ws);
    rule.lastRunAt = nowIso();
    rule.runCount += 1;
    ws.automationRuns.unshift({
      id: nextId(ws),
      userId: 1,
      ruleId: rule.id,
      ruleName: rule.name,
      triggerType: rule.triggerType,
      status: 'completed',
      idempotencyKey: `local_${rule.id}_${Date.now()}`,
      attemptCount: 1,
      inputSummary: 'Manual rule trigger in Guest Mode',
      outputSummary: `Executed "${rule.name}" (${createdNotifs} new alerts).`,
      errorMessage: '',
      durationMs: 12,
      executedAt: nowIso(),
    });
    saveWorkspace(ws);
    return { result: { executed: 1, completed: 1, failed: 0, skipped: 0 } };
  },

  runAutomationCycle: async () => {
    const ws = loadWorkspace();
    const createdNotifs = runDeadlineAutomationLocal(ws);
    const activeCount = ws.automationRules.filter((r) => r.enabled).length;
    for (const r of ws.automationRules.filter((x) => x.enabled)) {
      r.lastRunAt = nowIso();
      r.runCount += 1;
    }
    ws.automationRuns.unshift({
      id: nextId(ws),
      userId: 1,
      ruleId: null,
      ruleName: 'Full Automation Cycle',
      triggerType: 'scheduled',
      status: 'completed',
      idempotencyKey: `cycle_${Date.now()}`,
      attemptCount: 1,
      inputSummary: `${activeCount} active rules evaluated`,
      outputSummary: `Cycle completed (${createdNotifs} new deadline reminders).`,
      errorMessage: '',
      durationMs: 18,
      executedAt: nowIso(),
    });
    saveWorkspace(ws);
    return {
      executed: activeCount,
      completed: activeCount,
      failed: 0,
      skipped: 0,
    };
  },

  updateAutomationPreferences: async (
    payload: Partial<{
      autoScheduleEnabled: boolean;
      deadlineReminderDaysJson: number[];
      customReminderDays: number;
      autoQuizEnabled: boolean;
      quizFrequencyDays: number;
      weakTopicThreshold: number;
      weeklyReportEnabled: boolean;
      autoPdfIntelligence: boolean;
      attendanceThreshold: number;
    }>
  ): Promise<{ preferences: AutomationPreferencesItem }> => {
    const ws = loadWorkspace();
    ws.automationPreferences = {
      ...ws.automationPreferences,
      ...payload,
      updatedAt: nowIso(),
    };
    saveWorkspace(ws);
    return { preferences: ws.automationPreferences };
  },

  generateWeeklyReport: async (): Promise<{ report: WeeklyReportItem }> => {
    const ws = loadWorkspace();
    const overview = await guestStore.getAnalyticsOverview();
    const weakTopics = overview.adaptive.weakTopics.map((w) => `${w.subjectName}: ${w.topic}`);

    const aiRes = await apiFetch<{
      aiSummary: string;
      improvementSuggestions: string[];
    }>('/api/guest-ai/automation/weekly-report', {
      method: 'POST',
      body: JSON.stringify({
        avgQuizScore: overview.kpis.avgQuizScore,
        studyHours: overview.kpis.weeklyStudyHours,
        tasksCompleted: overview.kpis.completedTasks,
        tasksTotal: overview.kpis.completedTasks + overview.kpis.pendingTasks,
        weakTopics,
        attendancePct: overview.attendance?.avgPercentage ?? 0,
      }),
    });

    const report: WeeklyReportItem = {
      id: nextId(ws),
      userId: 1,
      weekStartDate: offsetDateIso(-6),
      weekEndDate: todayDateIso(),
      avgQuizScore: overview.kpis.avgQuizScore,
      totalStudyHours: overview.kpis.weeklyStudyHours,
      tasksCompleted: overview.kpis.completedTasks,
      tasksPending: overview.kpis.pendingTasks,
      weakTopicsJson: weakTopics,
      aiRecommendations: aiRes.improvementSuggestions.join(' | '),
      reportSummary: aiRes.aiSummary,
      createdAt: nowIso(),
    };
    ws.weeklyReports.unshift(report);
    saveWorkspace(ws);
    return { report };
  },

  recalculateStudySchedule: async () => {
    const ws = loadWorkspace();
    const subjectsInput =
      ws.enrollments.length > 0
        ? ws.enrollments.map((e) => ({
            subjectName: e.name,
            examDate: e.examDate || offsetDateIso(14),
            difficulty: (e.difficulty === 'hard' || e.difficulty === 'easy'
              ? e.difficulty
              : 'medium') as 'easy' | 'medium' | 'hard',
            pendingTopics: ws.revisionQueue
              .filter((r) => r.subjectName === e.name && r.status !== 'completed')
              .map((r) => r.topic)
              .join(', '),
          }))
        : ws.subjects.slice(0, 3).map((s) => ({
            subjectName: s.name,
            examDate: offsetDateIso(14),
            difficulty: (s.difficulty === 'hard' || s.difficulty === 'easy'
              ? s.difficulty
              : 'medium') as 'easy' | 'medium' | 'hard',
            pendingTopics: '',
          }));

    const prefs = loadGuestPreferences();
    const res = await guestStore.generateStudyPlan({
      title: `Recalculated Adaptive Plan (${todayDateIso()})`,
      dailyHours: prefs.dailyStudyGoalHours || 4,
      daysCount: 7,
      focusNotes: 'Automatically recalculated based on updated priorities and exam dates.',
      subjectsInput,
    });
    return {
      studyPlanId: res.studyPlan.id,
      sessionCount: res.studyPlan.sessions.length,
      title: res.studyPlan.title,
    };
  },

  generateWeakTopicQuiz: async () => {
    const ws = loadWorkspace();
    const targetRev = ws.revisionQueue.find((r) => r.status !== 'completed');
    const adaptive = computeGuestAdaptive(ws);
    const subjectName =
      targetRev?.subjectName || adaptive.subjectRankings[0]?.subjectName || 'Operating Systems';
    const topic = targetRev?.topic || `${subjectName} Core Concepts`;

    const res = await guestStore.generateQuiz({
      subjectName,
      topic,
      difficulty: 'medium',
      questionCount: 5,
      timeLimitMinutes: 10,
    });
    return {
      quizId: res.quiz.id,
      subjectName,
      topic,
      questionCount: res.quiz.totalQuestions,
    };
  },

  updateRevisionStatus: async (
    id: number,
    status: 'pending' | 'in_progress' | 'completed'
  ): Promise<{ revision: RevisionQueueItem }> => {
    const ws = loadWorkspace();
    const rev = ws.revisionQueue.find((r) => r.id === id);
    if (!rev) throw new Error('Revision item not found.');
    rev.status = status;
    rev.updatedAt = nowIso();
    saveWorkspace(ws);
    return { revision: rev };
  },

  // --- Coding Assistant (Gemini AI + LocalStorage) ---
  getCodingOverview: async () => {
    const ws = loadWorkspace();
    return { sessions: ws.codingSessions, questions: ws.codingQuestions };
  },

  analyzeCode: async (payload: {
    language: CodingLanguage;
    mode: CodingMode;
    title?: string;
    codeSnippet?: string;
    prompt?: string;
  }): Promise<{ session: CodingSessionItem }> => {
    const aiRes = await apiFetch<{
      title: string;
      aiResponseJson: CodingSessionItem['aiResponseJson'];
    }>('/api/guest-ai/coding/analyze', {
      method: 'POST',
      body: JSON.stringify(payload),
    });

    const ws = loadWorkspace();
    const session: CodingSessionItem = {
      id: nextId(ws),
      userId: 1,
      language: payload.language,
      mode: payload.mode,
      title: aiRes.title,
      codeSnippet: payload.codeSnippet ?? '',
      prompt: payload.prompt ?? '',
      aiResponseJson: aiRes.aiResponseJson,
      createdAt: nowIso(),
    };
    ws.codingSessions.unshift(session);
    addActivityLog(ws, {
      actionType: 'coding_session',
      entityType: 'coding_session',
      summary: `AI Coding (${payload.language.toUpperCase()} · ${payload.mode}): ${session.title}`,
    });
    saveWorkspace(ws);
    return { session };
  },

  generateCodingPractice: async (payload: {
    language: CodingLanguage;
    topic: string;
    difficulty: 'easy' | 'medium' | 'hard';
  }): Promise<{ question: CodingQuestionItem }> => {
    const aiRes = await apiFetch<{
      question: Omit<CodingQuestionItem, 'id' | 'userId' | 'completed' | 'createdAt'>;
    }>('/api/guest-ai/coding/practice', {
      method: 'POST',
      body: JSON.stringify(payload),
    });

    const ws = loadWorkspace();
    const question: CodingQuestionItem = {
      id: nextId(ws),
      userId: 1,
      ...aiRes.question,
      completed: false,
      createdAt: nowIso(),
    };
    ws.codingQuestions.unshift(question);
    saveWorkspace(ws);
    return { question };
  },

  toggleCodingPracticeComplete: async (id: number): Promise<{ question: CodingQuestionItem }> => {
    const ws = loadWorkspace();
    const q = ws.codingQuestions.find((x) => x.id === id);
    if (!q) throw new Error('Practice question not found.');
    q.completed = !q.completed;
    if (q.completed) {
      addPointEntry(ws, {
        points: 30,
        eventType: 'coding_completed',
        referenceKey: `coding_question_${id}`,
        description: `Solved coding challenge: ${q.title} (${q.language.toUpperCase()})`,
      });
    }
    saveWorkspace(ws);
    return { question: q };
  },

  deleteCodingSession: async (id: number) => {
    const ws = loadWorkspace();
    ws.codingSessions = ws.codingSessions.filter((s) => s.id !== id);
    saveWorkspace(ws);
    return { ok: true };
  },

  deleteCodingPractice: async (id: number) => {
    const ws = loadWorkspace();
    ws.codingQuestions = ws.codingQuestions.filter((q) => q.id !== id);
    saveWorkspace(ws);
    return { ok: true };
  },

  // --- Voice Assistant ---
  getVoiceLogs: async (): Promise<{ logs: VoiceLogItem[] }> => {
    const ws = loadWorkspace();
    return { logs: ws.voiceLogs };
  },

  askVoiceAssistant: async (payload: {
    transcript: string;
    inputMode: 'voice' | 'text';
    ttsUsed: boolean;
    subjectName?: string;
  }): Promise<{ log: VoiceLogItem }> => {
    const aiRes = await apiFetch<{ answerText: string }>('/api/guest-ai/voice/ask', {
      method: 'POST',
      body: JSON.stringify({
        transcript: payload.transcript,
        subjectName: payload.subjectName ?? 'General',
      }),
    });

    const ws = loadWorkspace();
    const log: VoiceLogItem = {
      id: nextId(ws),
      userId: 1,
      transcript: payload.transcript,
      aiResponse: aiRes.answerText,
      inputMode: payload.inputMode,
      ttsUsed: payload.ttsUsed,
      subjectName: payload.subjectName ?? 'General',
      createdAt: nowIso(),
    };
    ws.voiceLogs.unshift(log);
    addActivityLog(ws, {
      actionType: 'voice_query',
      entityType: 'voice_log',
      summary: `Voice Assistant (${payload.inputMode}): "${payload.transcript.slice(0, 70)}"`,
    });
    saveWorkspace(ws);
    return { log };
  },

  // --- Career & Resume ---
  getCareerOverview: async () => {
    const ws = loadWorkspace();
    return { profile: ws.careerProfile, resumes: ws.resumes };
  },

  uploadResume: async (formData: FormData): Promise<{ resume: ResumeAnalysisItem }> => {
    const aiRes = await apiFetch<
      Omit<ResumeAnalysisItem, 'id' | 'userId' | 'createdAt'>
    >('/api/guest-ai/career/resume-analyze', {
      method: 'POST',
      body: formData,
    });

    const ws = loadWorkspace();
    const resume: ResumeAnalysisItem = {
      id: nextId(ws),
      userId: 1,
      ...aiRes,
      createdAt: nowIso(),
    };
    ws.resumes.unshift(resume);
    ws.careerProfile = {
      ...ws.careerProfile,
      targetRole: aiRes.targetRole,
      currentSkillsJson: aiRes.parsedProfileJson.skills,
      missingSkillsJson: aiRes.missingSkillsJson,
      updatedAt: nowIso(),
    };
    addActivityLog(ws, {
      actionType: 'resume_analyzed',
      entityType: 'resume',
      summary: `Analyzed resume "${resume.fileName}" for ${resume.targetRole} (${resume.matchScore}% skill match)`,
    });
    saveWorkspace(ws);
    return { resume };
  },

  generateCareerRoadmap: async (payload: {
    targetRole: string;
    careerInterests: string[];
    currentSkills: string[];
  }): Promise<{ profile: CareerProfileItem }> => {
    const aiRes = await apiFetch<{
      missingSkillsJson: string[];
      roadmapJson: CareerProfileItem['roadmapJson'];
      interviewPrepJson: CareerProfileItem['interviewPrepJson'];
    }>('/api/guest-ai/career/roadmap', {
      method: 'POST',
      body: JSON.stringify(payload),
    });

    const ws = loadWorkspace();
    ws.careerProfile = {
      ...ws.careerProfile,
      targetRole: payload.targetRole,
      careerInterestsJson: payload.careerInterests,
      currentSkillsJson: payload.currentSkills,
      missingSkillsJson: aiRes.missingSkillsJson,
      roadmapJson: aiRes.roadmapJson,
      interviewPrepJson: aiRes.interviewPrepJson,
      updatedAt: nowIso(),
    };
    saveWorkspace(ws);
    return { profile: ws.careerProfile };
  },

  // --- Attendance ---
  getAttendanceOverview: async () => {
    const ws = loadWorkspace();
    const subjects: AttendanceSubjectItem[] = ws.attendanceSubjects.map((sub) => ({
      ...sub,
      ...computeAttendanceStats(
        ws.attendanceRecords.filter((r) => r.attendanceSubjectId === sub.id),
        sub.targetPercentage
      ),
    }));
    const withClasses = subjects.filter((s) => s.totalClasses > 0);
    const overallPercentage =
      withClasses.length > 0
        ? Number(
            (withClasses.reduce((acc, s) => acc + s.percentage, 0) / withClasses.length).toFixed(1)
          )
        : 100;

    return {
      subjects,
      records: ws.attendanceRecords,
      overallPercentage,
      shortageCount: subjects.filter((s) => s.shortage).length,
      attendanceThreshold: ws.automationPreferences.attendanceThreshold ?? 75,
    };
  },

  createAttendanceSubject: async (payload: {
    code: string;
    name: string;
    subjectId?: number | null;
    targetPercentage: number;
  }): Promise<{ subject: AttendanceSubjectItem }> => {
    const ws = loadWorkspace();
    const base = {
      id: nextId(ws),
      userId: 1,
      subjectId: payload.subjectId ?? null,
      code: payload.code,
      name: payload.name,
      targetPercentage: payload.targetPercentage,
      sourceType: 'manual' as const,
      createdAt: nowIso(),
    };
    ws.attendanceSubjects.push(base);
    saveWorkspace(ws);
    return {
      subject: {
        ...base,
        ...computeAttendanceStats([], base.targetPercentage),
      },
    };
  },

  createAttendanceRecord: async (payload: {
    attendanceSubjectId: number;
    sessionDate: string;
    status: 'present' | 'absent';
    sourceType?: 'manual' | 'verified';
    notes?: string;
  }) => {
    const ws = loadWorkspace();
    const sub = ws.attendanceSubjects.find((s) => s.id === payload.attendanceSubjectId);
    if (!sub) throw new Error('Attendance subject not found.');
    const record: AttendanceRecordItem = {
      id: nextId(ws),
      userId: 1,
      attendanceSubjectId: payload.attendanceSubjectId,
      sessionDate: payload.sessionDate,
      status: payload.status,
      sourceType: payload.sourceType ?? 'manual',
      verifiedByUserId: null,
      notes: payload.notes ?? '',
      createdAt: nowIso(),
    };
    ws.attendanceRecords.unshift(record);
    saveWorkspace(ws);
    const stats = computeAttendanceStats(
      ws.attendanceRecords.filter((r) => r.attendanceSubjectId === sub.id),
      sub.targetPercentage
    );
    return { record, stats };
  },

  updateAttendanceRecord: async (
    id: number,
    payload: Partial<{
      status: 'present' | 'absent';
      sessionDate: string;
      sourceType: 'manual' | 'verified';
      notes: string;
    }>
  ) => {
    const ws = loadWorkspace();
    const record = ws.attendanceRecords.find((r) => r.id === id);
    if (!record) throw new Error('Attendance record not found.');
    Object.assign(record, payload);
    saveWorkspace(ws);
    return { record };
  },

  deleteAttendanceSubject: async (id: number) => {
    const ws = loadWorkspace();
    ws.attendanceSubjects = ws.attendanceSubjects.filter((s) => s.id !== id);
    ws.attendanceRecords = ws.attendanceRecords.filter((r) => r.attendanceSubjectId !== id);
    saveWorkspace(ws);
    return { ok: true };
  },

  deleteAttendanceRecord: async (id: number) => {
    const ws = loadWorkspace();
    ws.attendanceRecords = ws.attendanceRecords.filter((r) => r.id !== id);
    saveWorkspace(ws);
    return { ok: true };
  },

  // --- Gamification ---
  getGamificationOverview: async (): Promise<GamificationOverview> => {
    const ws = loadWorkspace();
    return computeGuestGamification(ws);
  },

  updateWeeklyGoal: async (weeklyGoalPoints: number) => {
    const ws = loadWorkspace();
    ws.weeklyGoalPoints = weeklyGoalPoints;
    saveWorkspace(ws);
    return { streak: computeGuestGamification(ws).streak };
  },

  // --- Exam Prep ---
  getExamPrepOverview: async () => {
    const ws = loadWorkspace();
    return {
      syllabi: ws.examSyllabi,
      mockTests: ws.mockTests,
      attempts: ws.mockTestAttempts,
    };
  },

  createExamSyllabus: async (payload: {
    subjectId?: number | null;
    subjectName: string;
    examDate?: string;
    targetScore: number;
    topicsRaw: string;
  }): Promise<{ syllabus: ExamSyllabusItem }> => {
    const ws = loadWorkspace();
    const syllabusId = nextId(ws);
    const rawLines = payload.topicsRaw
      .split(/[\n,;]+/)
      .map((s) => s.trim())
      .filter((s) => s.length >= 2)
      .slice(0, 25);

    const topics: ExamTopicItem[] = (rawLines.length ? rawLines : [payload.subjectName]).map(
      (topicName, idx) => ({
        id: nextId(ws),
        syllabusId,
        userId: 1,
        unitName: `Unit ${Math.floor(idx / 3) + 1}`,
        topicName: topicName.slice(0, 140),
        weightage: idx < 2 ? 'high' : 'medium',
        isImportant: idx < 2,
        completed: false,
      })
    );

    const syllabus: ExamSyllabusItem = {
      id: syllabusId,
      userId: 1,
      subjectId: payload.subjectId ?? null,
      subjectName: payload.subjectName,
      examDate: payload.examDate ?? '',
      targetScore: payload.targetScore,
      readinessScore: 0,
      readinessSummary: 'Syllabus created. Complete topics and mock tests to update readiness.',
      importantTopicsJson: [],
      revisionPlanJson: [],
      topics,
      createdAt: nowIso(),
    };
    recomputeSyllabusReadinessLocal(ws, syllabus);
    ws.examSyllabi.unshift(syllabus);
    saveWorkspace(ws);
    return { syllabus };
  },

  updateExamTopic: async (
    id: number,
    payload: Partial<{
      completed: boolean;
      isImportant: boolean;
      weightage: 'low' | 'medium' | 'high';
    }>
  ) => {
    const ws = loadWorkspace();
    for (const syl of ws.examSyllabi) {
      const topic = syl.topics.find((t) => t.id === id);
      if (topic) {
        const wasCompleted = topic.completed;
        Object.assign(topic, payload);
        if (payload.completed === true && !wasCompleted) {
          addPointEntry(ws, {
            points: 10,
            eventType: 'exam_topic_completed',
            referenceKey: `exam_topic_${id}`,
            description: `Completed exam syllabus topic: ${topic.topicName}`,
          });
        }
        recomputeSyllabusReadinessLocal(ws, syl);
        saveWorkspace(ws);
        return { topic, syllabus: syl };
      }
    }
    throw new Error('Exam topic not found.');
  },

  generateExamAiPlan: async (syllabusId: number): Promise<{ syllabus: ExamSyllabusItem }> => {
    const ws = loadWorkspace();
    const syl = ws.examSyllabi.find((s) => s.id === syllabusId);
    if (!syl) throw new Error('Exam syllabus not found.');

    const aiRes = await apiFetch<{
      importantTopicsJson: string[];
      revisionPlanJson: ExamSyllabusItem['revisionPlanJson'];
    }>('/api/guest-ai/exam-prep/ai-plan', {
      method: 'POST',
      body: JSON.stringify({
        subjectName: syl.subjectName,
        examDate: syl.examDate,
        targetScore: syl.targetScore,
        topics: syl.topics.map((t) => ({
          unitName: t.unitName,
          topicName: t.topicName,
          weightage: t.weightage,
          completed: t.completed,
        })),
      }),
    });

    syl.importantTopicsJson = aiRes.importantTopicsJson;
    syl.revisionPlanJson = aiRes.revisionPlanJson;
    saveWorkspace(ws);
    return { syllabus: syl };
  },

  generateMockTest: async (payload: {
    syllabusId: number;
    questionCount: number;
    durationMinutes: number;
  }): Promise<{ mockTest: MockTestItem }> => {
    const ws = loadWorkspace();
    const syl = ws.examSyllabi.find((s) => s.id === payload.syllabusId);
    if (!syl) throw new Error('Exam syllabus not found.');

    const aiRes = await apiFetch<{
      title: string;
      questions: Array<{
        topic: string;
        questionText: string;
        options: string[];
        correctIndex: number;
        explanation: string;
      }>;
    }>('/api/guest-ai/exam-prep/mock-test', {
      method: 'POST',
      body: JSON.stringify({
        subjectName: syl.subjectName,
        topicNames: syl.topics.map((t) => t.topicName).slice(0, 10),
        questionCount: payload.questionCount,
      }),
    });

    const mockTest: MockTestItem = {
      id: nextId(ws),
      userId: 1,
      syllabusId: syl.id,
      subjectId: syl.subjectId,
      subjectName: syl.subjectName,
      title: aiRes.title,
      durationMinutes: payload.durationMinutes,
      totalQuestions: aiRes.questions.length,
      questionsJson: aiRes.questions.map((q, idx) => ({
        index: idx,
        ...q,
      })),
      createdAt: nowIso(),
    };
    ws.mockTests.unshift(mockTest);
    saveWorkspace(ws);
    return { mockTest };
  },

  submitMockTest: async (
    mockTestId: number,
    payload: {
      answers: Array<{ questionIndex: number; selectedIndex: number }>;
      timeTakenSeconds: number;
    }
  ): Promise<{ attempt: MockTestAttemptItem }> => {
    const ws = loadWorkspace();
    const mt = ws.mockTests.find((m) => m.id === mockTestId);
    if (!mt) throw new Error('Mock test not found.');

    const ansMap = new Map(payload.answers.map((a) => [a.questionIndex, a.selectedIndex]));
    let score = 0;
    const weakSet = new Set<string>();
    const answersJson = mt.questionsJson.map((q) => {
      const sel = ansMap.get(q.index) ?? -1;
      const isCorrect = sel === q.correctIndex;
      if (isCorrect) score += 1;
      else weakSet.add(q.topic);
      return { questionIndex: q.index, selectedIndex: sel, isCorrect };
    });

    const percentage =
      mt.questionsJson.length > 0 ? Math.round((score / mt.questionsJson.length) * 100) : 0;

    const attempt: MockTestAttemptItem = {
      id: nextId(ws),
      mockTestId,
      userId: 1,
      score,
      totalQuestions: mt.questionsJson.length,
      percentage,
      timeTakenSeconds: payload.timeTakenSeconds,
      answersJson,
      weakTopicsJson: Array.from(weakSet),
      completedAt: nowIso(),
    };
    ws.mockTestAttempts.unshift(attempt);
    const syl = ws.examSyllabi.find((s) => s.id === mt.syllabusId);
    if (syl) recomputeSyllabusReadinessLocal(ws, syl);
    addPointEntry(ws, {
      points: percentage >= 75 ? 40 : 25,
      eventType: 'mock_test_completed',
      referenceKey: `mock_attempt_${attempt.id}`,
      description: `Completed mock test "${mt.title}" (${percentage}%)`,
    });
    saveWorkspace(ws);
    return { attempt };
  },

  deleteExamSyllabus: async (id: number) => {
    const ws = loadWorkspace();
    ws.examSyllabi = ws.examSyllabi.filter((s) => s.id !== id);
    ws.mockTests = ws.mockTests.filter((m) => m.syllabusId !== id);
    saveWorkspace(ws);
    return { ok: true };
  },
};
