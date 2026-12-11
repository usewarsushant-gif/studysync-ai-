import { Type } from '@google/genai';
import { and, desc, eq, gte } from 'drizzle-orm';
import { db } from '../../src/db/index.ts';
import {
  activityLogs,
  attendanceRecords,
  attendanceSubjects,
  automationPreferences,
  automationRules,
  automationRuns,
  careerProfiles,
  documents,
  notifications,
  quizAttempts,
  quizQuestions,
  quizzes,
  revisionQueue,
  studentStreaks,
  studentSubjects,
  studyPlans,
  studySessions,
  subjects,
  summaries,
  tasks,
  users,
  weeklyReports,
} from '../../src/db/schema.ts';
import { computeAdaptiveAnalysis } from '../algorithms/adaptiveEngine.ts';
import { computeSubjectAttendanceStats } from './attendanceAnalytics.ts';
import { ensureStreakRow, evaluateAndGrantBadges } from './gamificationService.ts';
import {
  formatGeminiError,
  generateStructuredContent,
  parseGeminiJson,
} from './geminiClient.ts';

export type AutomationTriggerType =
  | 'quiz_submitted'
  | 'deadline_approaching'
  | 'weekly_schedule'
  | 'pdf_uploaded'
  | 'schedule_change'
  | 'low_score_streak'
  | 'attendance_shortage'
  | 'milestone_reached';

export type AutomationConditionField =
  | 'score_below'
  | 'attendance_below'
  | 'task_incomplete'
  | 'weekly_data_ready'
  | 'pdf_processed'
  | 'exam_changed'
  | 'always';

export type AutomationActionType =
  | 'adaptive_revision_and_notify'
  | 'send_deadline_reminder'
  | 'generate_weekly_report'
  | 'summarize_and_index_pdf'
  | 'recalculate_study_schedule'
  | 'generate_practice_quiz'
  | 'send_attendance_alert'
  | 'award_milestone_bonus';

export interface AutomationEventPayload {
  quizId?: number;
  attemptId?: number;
  subjectId?: number | null;
  subjectName?: string;
  topic?: string;
  percentage?: number;
  attendancePercentage?: number;
  classesNeeded?: number;
  documentId?: number;
  documentTitle?: string;
  hasPendingTasks?: boolean;
  triggerReason?: string;
  eventRef?: string;
}

export interface AutomationRuleRow {
  id: number;
  userId: number;
  name: string;
  description: string;
  triggerType: string;
  conditionField: string;
  conditionOperator: string;
  conditionValue: string;
  actionType: string;
  actionConfigJson: Record<string, unknown>;
  enabled: boolean;
  scheduleCron: string;
  nextRunAt: Date | null;
  lastRunAt: Date | null;
  runCount: number;
  createdAt: Date;
  updatedAt: Date;
}

export interface AutomationPreferencesRow {
  id: number;
  userId: number;
  autoScheduleEnabled: boolean;
  deadlineReminderDaysJson: number[];
  customReminderDays: number;
  autoQuizEnabled: boolean;
  quizFrequencyDays: number;
  weakTopicThreshold: number;
  weeklyReportEnabled: boolean;
  autoPdfIntelligence: boolean;
  attendanceThreshold: number;
  updatedAt: Date;
}

export function evaluateCondition(
  rule: {
    conditionField: string;
    conditionOperator: string;
    conditionValue: string;
  },
  payload: AutomationEventPayload,
  weakTopicThreshold = 60
): boolean {
  const field = rule.conditionField;
  const op = rule.conditionOperator;
  const targetVal = rule.conditionValue;

  if (field === 'always') return true;

  if (field === 'score_below') {
    const score = typeof payload.percentage === 'number' ? payload.percentage : 100;
    const threshold = Number(targetVal) || weakTopicThreshold;
    if (op === 'lte') return score <= threshold;
    return score < threshold;
  }

  if (field === 'attendance_below') {
    if (typeof payload.attendancePercentage !== 'number') return true;
    const threshold = Number(targetVal) || 75;
    if (op === 'lte') return payload.attendancePercentage <= threshold;
    return payload.attendancePercentage < threshold;
  }

  if (field === 'task_incomplete') {
    if (payload.hasPendingTasks === undefined) return true;
    return targetVal === 'false' ? !payload.hasPendingTasks : payload.hasPendingTasks;
  }

  if (field === 'weekly_data_ready') {
    return true;
  }

  if (field === 'pdf_processed') {
    return typeof payload.documentId === 'number' && payload.documentId > 0;
  }

  if (field === 'exam_changed') {
    return true;
  }

  return true;
}

export function buildIdempotencyKey(params: {
  ruleId: number;
  triggerType: string;
  payload: AutomationEventPayload;
}): string {
  const today = new Date().toISOString().slice(0, 10);
  if (params.payload.eventRef) {
    return `rule_${params.ruleId}_${params.triggerType}_${params.payload.eventRef}`;
  }
  if (params.triggerType === 'quiz_submitted' && params.payload.attemptId) {
    return `rule_${params.ruleId}_quiz_attempt_${params.payload.attemptId}`;
  }
  if (params.triggerType === 'pdf_uploaded' && params.payload.documentId) {
    return `rule_${params.ruleId}_pdf_${params.payload.documentId}`;
  }
  if (params.triggerType === 'weekly_schedule') {
    const weekBucket = getWeekStartIso(new Date());
    return `rule_${params.ruleId}_weekly_${weekBucket}`;
  }
  if (params.triggerType === 'schedule_change') {
    const hourBucket = new Date().toISOString().slice(0, 13);
    return `rule_${params.ruleId}_sched_${hourBucket}`;
  }
  return `rule_${params.ruleId}_${params.triggerType}_${today}`;
}

function getWeekStartIso(date: Date): string {
  const d = new Date(date);
  const day = d.getDay();
  const diff = d.getDate() - day + (day === 0 ? -6 : 1);
  d.setDate(diff);
  return d.toISOString().slice(0, 10);
}

async function insertNotificationIfNotDuplicate(params: {
  userId: number;
  category: string;
  title: string;
  message: string;
}): Promise<boolean> {
  const startOfDay = new Date();
  startOfDay.setHours(0, 0, 0, 0);

  const existing = await db
    .select({ id: notifications.id })
    .from(notifications)
    .where(
      and(
        eq(notifications.userId, params.userId),
        eq(notifications.title, params.title),
        gte(notifications.createdAt, startOfDay)
      )
    )
    .limit(1);

  if (existing.length > 0) return false;

  await db.insert(notifications).values({
    userId: params.userId,
    category: params.category,
    title: params.title,
    message: params.message,
    isRead: false,
  });
  return true;
}

export async function ensureDefaultAutomationSetup(userId: number): Promise<{
  preferences: AutomationPreferencesRow;
  rules: AutomationRuleRow[];
}> {
  let [prefs] = await db
    .select()
    .from(automationPreferences)
    .where(eq(automationPreferences.userId, userId));

  if (!prefs) {
    [prefs] = await db
      .insert(automationPreferences)
      .values({
        userId,
        autoScheduleEnabled: true,
        deadlineReminderDaysJson: [3, 1],
        customReminderDays: 5,
        autoQuizEnabled: true,
        quizFrequencyDays: 3,
        weakTopicThreshold: 60,
        weeklyReportEnabled: true,
        autoPdfIntelligence: true,
      })
      .returning();
  }

  let rules = await db
    .select()
    .from(automationRules)
    .where(eq(automationRules.userId, userId))
    .orderBy(automationRules.id);

  if (rules.length === 0) {
    const now = new Date();
    const sixHoursLater = new Date(now.getTime() + 6 * 3600_000);
    const threeDaysLater = new Date(now.getTime() + 3 * 86400_000);
    const sevenDaysLater = new Date(now.getTime() + 7 * 86400_000);

    rules = await db
      .insert(automationRules)
      .values([
        {
          userId,
          name: 'Low Quiz Score → Adaptive Revision',
          description:
            'When a quiz score falls below 50%, escalate topic priority in the revision queue, create a revision task, and notify the student.',
          triggerType: 'quiz_submitted',
          conditionField: 'score_below',
          conditionOperator: 'lt',
          conditionValue: '50',
          actionType: 'adaptive_revision_and_notify',
          actionConfigJson: { createTask: true },
          enabled: true,
          scheduleCron: 'event',
          nextRunAt: null,
        },
        {
          userId,
          name: 'Approaching Deadline → Smart Reminder',
          description:
            'Monitors incomplete tasks at 3 days, 1 day, custom reminder window, and overdue dates without duplicate alerts.',
          triggerType: 'deadline_approaching',
          conditionField: 'task_incomplete',
          conditionOperator: 'eq',
          conditionValue: 'true',
          actionType: 'send_deadline_reminder',
          actionConfigJson: { includeOverdue: true },
          enabled: true,
          scheduleCron: '0 */6 * * *',
          nextRunAt: sixHoursLater,
        },
        {
          userId,
          name: 'Weekly Schedule → Performance Report',
          description:
            'Aggregates weekly quiz averages, study hours, task completion, and weak topics with Gemini recommendations.',
          triggerType: 'weekly_schedule',
          conditionField: 'weekly_data_ready',
          conditionOperator: 'eq',
          conditionValue: 'true',
          actionType: 'generate_weekly_report',
          actionConfigJson: {},
          enabled: true,
          scheduleCron: '0 8 * * 1',
          nextRunAt: sevenDaysLater,
        },
        {
          userId,
          name: 'New PDF Uploaded → Auto Summary & RAG Alert',
          description:
            'Generates structured revision notes and key definitions automatically after PDF embedding ingestion.',
          triggerType: 'pdf_uploaded',
          conditionField: 'pdf_processed',
          conditionOperator: 'eq',
          conditionValue: 'true',
          actionType: 'summarize_and_index_pdf',
          actionConfigJson: {},
          enabled: true,
          scheduleCron: 'event',
          nextRunAt: null,
        },
        {
          userId,
          name: 'Exam or Goal Updated → Adaptive Reschedule',
          description:
            'Recalculates study timetable blocks automatically when exam dates or daily availability hours change.',
          triggerType: 'schedule_change',
          conditionField: 'exam_changed',
          conditionOperator: 'eq',
          conditionValue: 'true',
          actionType: 'recalculate_study_schedule',
          actionConfigJson: { daysCount: 7 },
          enabled: true,
          scheduleCron: 'event',
          nextRunAt: null,
        },
        {
          userId,
          name: 'Weak Topic Streak → Auto Practice Quiz',
          description:
            'Automatically generates targeted 5-question Gemini practice quizzes on the lowest-performing topic.',
          triggerType: 'low_score_streak',
          conditionField: 'score_below',
          conditionOperator: 'lt',
          conditionValue: '60',
          actionType: 'generate_practice_quiz',
          actionConfigJson: { questionCount: 5 },
          enabled: true,
          scheduleCron: '0 9 */3 * *',
          nextRunAt: threeDaysLater,
        },
        {
          userId,
          name: 'Attendance Drop → Shortage Alert',
          description:
            'Monitors subject attendance percentages against your configured threshold and alerts how many consecutive classes are needed.',
          triggerType: 'attendance_shortage',
          conditionField: 'attendance_below',
          conditionOperator: 'lt',
          conditionValue: '75',
          actionType: 'send_attendance_alert',
          actionConfigJson: {},
          enabled: true,
          scheduleCron: '0 */6 * * *',
          nextRunAt: sixHoursLater,
        },
      ])
      .returning();
  }

  return { preferences: prefs, rules };
}

export async function generateWeeklyReportForUser(userId: number): Promise<{
  report: typeof weeklyReports.$inferSelect;
}> {
  const now = new Date();
  const weekEndDate = now.toISOString().slice(0, 10);
  const start = new Date(now.getTime() - 6 * 86400_000);
  const weekStartDate = start.toISOString().slice(0, 10);

  const [logs, userTasks, attemptRows, analysis, careerProfileRows, attSubjs, attRecs, streakRows] =
    await Promise.all([
      db
        .select()
        .from(activityLogs)
        .where(and(eq(activityLogs.userId, userId), gte(activityLogs.createdAt, start))),
      db.select().from(tasks).where(eq(tasks.userId, userId)),
      db
        .select()
        .from(quizAttempts)
        .where(eq(quizAttempts.userId, userId))
        .orderBy(desc(quizAttempts.id)),
      computeAdaptiveAnalysis(userId),
      db.select().from(careerProfiles).where(eq(careerProfiles.userId, userId)).limit(1),
      db.select().from(attendanceSubjects).where(eq(attendanceSubjects.userId, userId)),
      db.select().from(attendanceRecords).where(eq(attendanceRecords.userId, userId)),
      db.select().from(studentStreaks).where(eq(studentStreaks.userId, userId)).limit(1),
    ]);

  const completedAttempts = attemptRows.filter((a) => a.status === 'completed');
  const recentAttempts = completedAttempts.filter(
    (a) => a.completedAt && new Date(a.completedAt) >= start
  );
  const scorePool = recentAttempts.length > 0 ? recentAttempts : completedAttempts.slice(0, 10);
  const avgQuizScore =
    scorePool.length > 0
      ? Number(
          (
            scorePool.reduce((acc, a) => acc + Number(a.percentage || 0), 0) / scorePool.length
          ).toFixed(1)
        )
      : 0;

  const totalStudyHours = Number(
    logs.reduce((acc, l) => acc + Number(l.hoursLogged || 0), 0).toFixed(1)
  );
  const tasksCompleted = userTasks.filter((t) => t.status === 'completed').length;
  const tasksPending = userTasks.filter((t) => t.status === 'pending').length;
  const weakTopics = analysis.weakTopics.map((w) => `${w.subjectName}: ${w.topic} (${w.percentage}%)`);

  const careerProfile = careerProfileRows[0];
  const attSummary = attSubjs.map((s) => {
    const recs = attRecs.filter((r) => r.attendanceSubjectId === s.id);
    const st = computeSubjectAttendanceStats(recs, s.targetPercentage);
    return `${s.code}: ${st.percentage}%`;
  });
  const streakSummary = streakRows[0]
    ? `${streakRows[0].totalPoints} pts (Level ${streakRows[0].level}, ${streakRows[0].currentStreak}d streak)`
    : 'No streak logged yet';

  let reportSummary = `Logged ${totalStudyHours}h across ${analysis.subjectRankings.length} subjects with ${avgQuizScore}% mean quiz accuracy (${tasksCompleted} tasks completed, ${tasksPending} pending; Gamification: ${streakSummary}).`;
  let aiRecommendations = analysis.recommendations.join(' ');

  try {
    const aiRes = await generateStructuredContent({
      contents: [
        `Generate a concise weekly B.Tech CSE academic & career progress report (${weekStartDate} to ${weekEndDate}).`,
        `Average Quiz Score: ${avgQuizScore}%`,
        `Total Study Hours Logged (7d): ${totalStudyHours}h`,
        `Tasks Completed: ${tasksCompleted}, Tasks Pending: ${tasksPending}`,
        `Gamification: ${streakSummary}`,
        `Attendance Snapshot: ${attSummary.join(', ') || 'No attendance subjects yet'}`,
        `Career Target Role: ${careerProfile?.targetRole ?? 'Software Engineer'} | Skill Gaps: ${(careerProfile?.missingSkillsJson ?? []).slice(0, 4).join(', ') || 'None analyzed yet'}`,
        `Weak Topics: ${weakTopics.slice(0, 5).join('; ') || 'None detected yet'}`,
        `Subject Priority Rankings: ${analysis.subjectRankings
          .slice(0, 4)
          .map((s) => `${s.subjectName} (${s.avgQuizScore}%, ${s.tier})`)
          .join(', ')}`,
      ].join('\n'),
      systemInstruction:
        'You are an academic and career mentor. Return a short 2-sentence executive summary covering academics + career readiness and 3 actionable personalized improvement suggestions in JSON.',
      responseSchema: {
        type: Type.OBJECT,
        properties: {
          reportSummary: { type: Type.STRING },
          aiRecommendations: { type: Type.STRING },
        },
        required: ['reportSummary', 'aiRecommendations'],
      },
    });
    const parsed = parseGeminiJson<{
      reportSummary?: string;
      aiRecommendations?: string;
    }>(aiRes.text);
    if (parsed.reportSummary?.trim()) reportSummary = parsed.reportSummary.trim();
    if (parsed.aiRecommendations?.trim()) aiRecommendations = parsed.aiRecommendations.trim();
  } catch (err) {
    // Preserve deterministic metric summary if Gemini is temporarily unavailable
    const formatted = formatGeminiError(err);
    aiRecommendations = `${analysis.recommendations.join(' ')} (AI note: ${formatted.message})`;
  }

  const [report] = await db
    .insert(weeklyReports)
    .values({
      userId,
      weekStartDate,
      weekEndDate,
      avgQuizScore,
      totalStudyHours,
      tasksCompleted,
      tasksPending,
      weakTopicsJson: weakTopics.slice(0, 8),
      aiRecommendations,
      reportSummary,
    })
    .returning();

  await insertNotificationIfNotDuplicate({
    userId,
    category: 'weekly_summary',
    title: `Weekly Performance Report (${weekStartDate} to ${weekEndDate})`,
    message: reportSummary,
  });

  return { report };
}

export async function recalculateStudyScheduleForUser(
  userId: number,
  reason = 'Adaptive schedule recalculation'
): Promise<{ studyPlanId: number; sessionCount: number; title: string }> {
  const [userRow] = await db.select().from(users).where(eq(users.id, userId));
  const enrollments = await db
    .select({
      subjectId: studentSubjects.subjectId,
      examDate: studentSubjects.examDate,
      subjectName: subjects.name,
      difficulty: subjects.difficulty,
    })
    .from(studentSubjects)
    .innerJoin(subjects, eq(studentSubjects.subjectId, subjects.id))
    .where(eq(studentSubjects.userId, userId));

  const fallbackSubjects =
    enrollments.length > 0
      ? enrollments
      : (await db.select().from(subjects).limit(4)).map((s) => ({
          subjectId: s.id,
          examDate: '',
          subjectName: s.name,
          difficulty: s.difficulty,
        }));

  const [adaptive, pendingRevisions, pendingTasks] = await Promise.all([
    computeAdaptiveAnalysis(userId),
    db
      .select()
      .from(revisionQueue)
      .where(and(eq(revisionQueue.userId, userId), eq(revisionQueue.status, 'pending'))),
    db
      .select()
      .from(tasks)
      .where(and(eq(tasks.userId, userId), eq(tasks.status, 'pending'))),
  ]);

  const dailyHours = Math.max(1, Math.min(12, Number(userRow?.dailyStudyGoalHours ?? 4)));
  const todayIso = new Date().toISOString().slice(0, 10);

  const weakSummary = adaptive.subjectRankings
    .slice(0, 4)
    .map((s) => `${s.subjectName} (Priority ${s.priorityScore}, Avg ${s.avgQuizScore}%)`)
    .join('; ');
  const revTopics = pendingRevisions
    .slice(0, 5)
    .map((r) => `${r.subjectName}: ${r.topic} (Streak ${r.failureStreak})`)
    .join('; ');
  const taskList = pendingTasks
    .slice(0, 5)
    .map((t) => `${t.subjectName}: ${t.title} due ${t.dueDate}`)
    .join('; ');

  const aiRes = await generateStructuredContent({
    contents: [
      `Generate an automatically recalculated 7-day adaptive study timetable starting ${todayIso}.`,
      `Reason: ${reason}`,
      `Daily Study Availability: ${dailyHours}h/day`,
      `Weak Subject Rankings: ${weakSummary || 'Balanced across subjects'}`,
      `Pending Adaptive Revision Topics: ${revTopics || 'None'}`,
      `Pending Deadlines: ${taskList || 'None'}`,
      'Subjects & Exam Dates:',
      ...fallbackSubjects.map(
        (s, idx) =>
          `${idx + 1}. ${s.subjectName} | Exam: ${s.examDate || 'TBD'} | Difficulty: ${s.difficulty}`
      ),
      'Return between 6 and 14 focused sessions.',
    ].join('\n'),
    systemInstruction:
      'You are an intelligent academic scheduler. Prioritize upcoming exams, weak subjects, and high failure-streak revision topics.',
    responseSchema: {
      type: Type.OBJECT,
      properties: {
        sessions: {
          type: Type.ARRAY,
          items: {
            type: Type.OBJECT,
            properties: {
              subjectName: { type: Type.STRING },
              dayLabel: { type: Type.STRING },
              sessionDate: { type: Type.STRING },
              topic: { type: Type.STRING },
              durationHours: { type: Type.NUMBER },
              sessionType: { type: Type.STRING },
              breakSuggestion: { type: Type.STRING },
              priorityRank: { type: Type.INTEGER },
              notes: { type: Type.STRING },
            },
            required: [
              'subjectName',
              'dayLabel',
              'sessionDate',
              'topic',
              'durationHours',
              'sessionType',
              'breakSuggestion',
              'priorityRank',
              'notes',
            ],
          },
        },
      },
      required: ['sessions'],
    },
  });

  const parsedPlan = parseGeminiJson<{
    sessions?: Array<{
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
  }>(aiRes.text);

  const sessionsList = (parsedPlan.sessions ?? []).slice(0, 20);
  if (sessionsList.length === 0) {
    throw new Error('Gemini returned empty study schedule sessions.');
  }

  const allSubjects = await db.select().from(subjects);
  const subjectIdByName = new Map(allSubjects.map((s) => [s.name.toLowerCase(), s.id]));

  const planTitle = `Auto-Adaptive Schedule (${todayIso})`;
  const [planRow] = await db
    .insert(studyPlans)
    .values({
      userId,
      title: planTitle,
      dailyHours,
      daysCount: 7,
      focusNotes: `${reason}. Adaptive focus: ${weakSummary}`,
    })
    .returning();

  const inserted = await db
    .insert(studySessions)
    .values(
      sessionsList.map((s) => ({
        studyPlanId: planRow.id,
        subjectId: subjectIdByName.get(s.subjectName.toLowerCase()) ?? null,
        subjectName: s.subjectName.slice(0, 100),
        dayLabel: s.dayLabel.slice(0, 30),
        sessionDate: /^\d{4}-\d{2}-\d{2}$/.test(s.sessionDate) ? s.sessionDate : todayIso,
        topic: s.topic.slice(0, 200),
        durationHours: Math.min(8, Math.max(0.5, Number(s.durationHours) || 1.5)),
        actualHours: 0,
        sessionType: s.sessionType.slice(0, 50),
        breakSuggestion: s.breakSuggestion.slice(0, 120),
        priorityRank: Math.max(1, Math.round(Number(s.priorityRank) || 1)),
        completed: false,
        notes: s.notes.slice(0, 400),
      }))
    )
    .returning();

  await insertNotificationIfNotDuplicate({
    userId,
    category: 'study_plan',
    title: 'Adaptive Study Schedule Recalculated',
    message: `Generated ${inserted.length} prioritized sessions (${dailyHours}h/day) based on exam dates and weak subjects.`,
  });

  return {
    studyPlanId: planRow.id,
    sessionCount: inserted.length,
    title: planTitle,
  };
}

export async function generatePracticeQuizForWeakTopic(
  userId: number,
  overrideTopic?: { subjectId?: number | null; subjectName?: string; topic?: string }
): Promise<{ quizId: number; subjectName: string; topic: string; questionCount: number }> {
  const [pendingRevs, analysis] = await Promise.all([
    db
      .select()
      .from(revisionQueue)
      .where(and(eq(revisionQueue.userId, userId), eq(revisionQueue.status, 'pending')))
      .orderBy(desc(revisionQueue.priorityScore)),
    computeAdaptiveAnalysis(userId),
  ]);

  const topRev = pendingRevs[0];
  const topWeak = analysis.weakTopics[0];
  const topRank = analysis.subjectRankings[0];

  const subjectId = overrideTopic?.subjectId ?? topRev?.subjectId ?? topRank?.subjectId ?? null;
  const subjectName =
    overrideTopic?.subjectName ??
    topRev?.subjectName ??
    topWeak?.subjectName ??
    topRank?.subjectName ??
    'Database Management Systems';
  const topic =
    overrideTopic?.topic ??
    topRev?.topic ??
    topWeak?.topic ??
    'Core Concepts & Problem Solving';

  const response = await generateStructuredContent({
    contents: `Generate 5 targeted 4-option multiple-choice practice questions on "${topic}" for B.Tech CSE subject "${subjectName}" to reinforce a weak academic area.`,
    systemInstruction:
      'You are an engineering adaptive tutor. Return exactly 5 unambiguous MCQs with 4 options each, correctIndex 0..3, and clear step-by-step explanations.',
    responseSchema: {
      type: Type.OBJECT,
      properties: {
        questions: {
          type: Type.ARRAY,
          items: {
            type: Type.OBJECT,
            properties: {
              questionText: { type: Type.STRING },
              options: { type: Type.ARRAY, items: { type: Type.STRING } },
              correctIndex: { type: Type.INTEGER },
              explanation: { type: Type.STRING },
            },
            required: ['questionText', 'options', 'correctIndex', 'explanation'],
          },
        },
      },
      required: ['questions'],
    },
  });

  const parsedJson = parseGeminiJson<{
    questions?: Array<{
      questionText: string;
      options: string[];
      correctIndex: number;
      explanation: string;
    }>;
  }>(response.text);

  const validQuestions = (parsedJson.questions ?? [])
    .filter((q) => Array.isArray(q.options) && q.options.length === 4)
    .slice(0, 8);

  if (validQuestions.length === 0) {
    throw new Error('Gemini did not return valid practice questions.');
  }

  const [quizRow] = await db
    .insert(quizzes)
    .values({
      userId,
      subjectId,
      subjectName,
      topic: `Auto Practice: ${topic}`.slice(0, 150),
      difficulty: 'medium',
      totalQuestions: validQuestions.length,
      timeLimitMinutes: 10,
    })
    .returning();

  const insertedQuestions = await db
    .insert(quizQuestions)
    .values(
      validQuestions.map((q, idx) => ({
        quizId: quizRow.id,
        questionIndex: idx,
        questionText: q.questionText.slice(0, 600),
        optionsJson: q.options.map((o) => String(o).slice(0, 250)),
        correctIndex: Math.min(3, Math.max(0, Math.round(Number(q.correctIndex) || 0))),
        explanation: q.explanation.slice(0, 700),
      }))
    )
    .returning();

  await db.insert(quizAttempts).values({
    quizId: quizRow.id,
    userId,
    score: 0,
    totalQuestions: insertedQuestions.length,
    percentage: 0,
    timeTakenSeconds: 0,
    status: 'in_progress',
  });

  await insertNotificationIfNotDuplicate({
    userId,
    category: 'revision',
    title: `Auto Practice Quiz Ready: ${topic}`,
    message: `Generated a ${insertedQuestions.length}-question practice quiz for ${subjectName} to strengthen your weak topic.`,
  });

  return {
    quizId: quizRow.id,
    subjectName,
    topic: quizRow.topic,
    questionCount: insertedQuestions.length,
  };
}

async function executeRuleAction(
  userId: number,
  rule: AutomationRuleRow,
  payload: AutomationEventPayload,
  prefs: AutomationPreferencesRow
): Promise<string> {
  switch (rule.actionType) {
    case 'adaptive_revision_and_notify': {
      const subjectName = payload.subjectName || 'Core Subject';
      const topic = payload.topic || 'Core Concepts';
      const score = typeof payload.percentage === 'number' ? payload.percentage : 42;

      const existing = await db
        .select()
        .from(revisionQueue)
        .where(
          and(
            eq(revisionQueue.userId, userId),
            eq(revisionQueue.subjectName, subjectName),
            eq(revisionQueue.topic, topic)
          )
        )
        .limit(1);

      let streak = 1;
      let priorityScore = Math.min(99, Math.max(60, 100 - score + 10));

      if (existing[0]) {
        streak = existing[0].failureStreak + 1;
        priorityScore = Math.min(99, Number((existing[0].priorityScore + 10 + (100 - score) * 0.15).toFixed(1)));
        await db
          .update(revisionQueue)
          .set({
            latestScore: score,
            failureStreak: streak,
            priorityScore,
            status: 'pending',
            sourceQuizId: payload.quizId ?? existing[0].sourceQuizId,
            updatedAt: new Date(),
          })
          .where(eq(revisionQueue.id, existing[0].id));
      } else {
        await db.insert(revisionQueue).values({
          userId,
          subjectId: payload.subjectId ?? null,
          subjectName,
          topic,
          latestScore: score,
          failureStreak: 1,
          priorityScore,
          status: 'pending',
          sourceQuizId: payload.quizId ?? null,
        });
      }

      // Create revision task if not already pending
      const due = new Date(Date.now() + 2 * 86400_000).toISOString().slice(0, 10);
      const revTaskTitle = `Revise Weak Topic: ${topic}`;
      const existingTasks = await db
        .select()
        .from(tasks)
        .where(and(eq(tasks.userId, userId), eq(tasks.title, revTaskTitle), eq(tasks.status, 'pending')))
        .limit(1);

      if (existingTasks.length === 0) {
        await db.insert(tasks).values({
          userId,
          subjectId: payload.subjectId ?? null,
          subjectName,
          title: revTaskTitle,
          description: `Automated adaptive revision task triggered after ${score}% quiz score (streak ${streak}).`,
          dueDate: due,
          priority: streak >= 2 ? 'high' : 'medium',
          status: 'pending',
        });
      }

      await insertNotificationIfNotDuplicate({
        userId,
        category: 'revision',
        title: `Adaptive Revision Queued: ${topic}`,
        message: `Scored ${score}% in ${subjectName}. Priority escalated to ${priorityScore} (streak ${streak}) and added to your revision tasks.`,
      });

      return `Queued "${topic}" (${subjectName}) at priority ${priorityScore} (streak ${streak}) and notified student.`;
    }

    case 'send_deadline_reminder': {
      const reminderDays = Array.from(
        new Set([...(prefs.deadlineReminderDaysJson ?? [3, 1]), prefs.customReminderDays].filter((d) => d > 0))
      );
      const maxWindowDays = Math.max(...reminderDays, 3);
      const today = new Date();
      today.setHours(0, 0, 0, 0);
      const todayIso = today.toISOString().slice(0, 10);

      const userTasks = await db
        .select()
        .from(tasks)
        .where(and(eq(tasks.userId, userId), eq(tasks.status, 'pending')));

      let notifiedCount = 0;
      let overdueCount = 0;

      for (const task of userTasks) {
        const due = new Date(`${task.dueDate}T00:00:00`);
        const diffDays = Math.round((due.getTime() - today.getTime()) / 86400_000);

        if (diffDays < 0) {
          overdueCount += 1;
          const inserted = await insertNotificationIfNotDuplicate({
            userId,
            category: 'deadline',
            title: `Overdue Task: ${task.title}`,
            message: `${task.subjectName} task has been overdue since ${task.dueDate}. Complete or reschedule it promptly.`,
          });
          if (inserted) notifiedCount += 1;
        } else if (reminderDays.includes(diffDays) || diffDays <= Math.min(1, maxWindowDays)) {
          const label = diffDays === 0 ? 'due today' : `due in ${diffDays} day${diffDays > 1 ? 's' : ''}`;
          const inserted = await insertNotificationIfNotDuplicate({
            userId,
            category: 'deadline',
            title: `Deadline Reminder (${label}): ${task.title}`,
            message: `${task.subjectName} deadline is ${task.dueDate} (${label}).`,
          });
          if (inserted) notifiedCount += 1;
        }
      }

      if (notifiedCount === 0 && userTasks.length === 0) {
        return `Checked deadlines (${todayIso}): 0 pending tasks.`;
      }
      return `Evaluated ${userTasks.length} pending tasks (${overdueCount} overdue); sent ${notifiedCount} deduplicated reminders.`;
    }

    case 'generate_weekly_report': {
      if (!prefs.weeklyReportEnabled) {
        return 'Skipped weekly report (disabled in automation preferences).';
      }
      const { report } = await generateWeeklyReportForUser(userId);
      return `Generated weekly report #${report.id} (${report.weekStartDate} to ${report.weekEndDate}, avg ${report.avgQuizScore}%, ${report.totalStudyHours}h).`;
    }

    case 'summarize_and_index_pdf': {
      if (!prefs.autoPdfIntelligence) {
        return 'Skipped PDF intelligence (disabled in automation preferences).';
      }
      let docId = payload.documentId;
      if (!docId) {
        const [latestDoc] = await db
          .select()
          .from(documents)
          .where(eq(documents.userId, userId))
          .orderBy(desc(documents.createdAt))
          .limit(1);
        docId = latestDoc?.id;
      }
      if (!docId) {
        return 'No uploaded PDF document found to summarize.';
      }

      const [doc] = await db.select().from(documents).where(eq(documents.id, docId));
      if (!doc) {
        return `Document #${docId} not found.`;
      }

      const existingSummary = await db
        .select({ id: summaries.id })
        .from(summaries)
        .where(and(eq(summaries.documentId, doc.id), eq(summaries.userId, userId)))
        .limit(1);

      if (existingSummary.length === 0 && doc.rawText.trim().length > 20) {
        const aiRes = await generateStructuredContent({
          contents: `Extract structured study intelligence for "${doc.title}" (${doc.pageCount} pages).\n\n${doc.rawText.slice(0, 35000)}`,
          systemInstruction:
            'You are an academic curriculum analyst. Output valid JSON matching the schema.',
          responseSchema: {
            type: Type.OBJECT,
            properties: {
              chapterSummaries: {
                type: Type.ARRAY,
                items: {
                  type: Type.OBJECT,
                  properties: {
                    chapter: { type: Type.STRING },
                    summary: { type: Type.STRING },
                  },
                  required: ['chapter', 'summary'],
                },
              },
              importantTopics: { type: Type.ARRAY, items: { type: Type.STRING } },
              keyDefinitions: {
                type: Type.ARRAY,
                items: {
                  type: Type.OBJECT,
                  properties: {
                    term: { type: Type.STRING },
                    definition: { type: Type.STRING },
                  },
                  required: ['term', 'definition'],
                },
              },
              revisionNotes: { type: Type.STRING },
              qaSet: {
                type: Type.ARRAY,
                items: {
                  type: Type.OBJECT,
                  properties: {
                    question: { type: Type.STRING },
                    answer: { type: Type.STRING },
                  },
                  required: ['question', 'answer'],
                },
              },
              importantConcepts: { type: Type.ARRAY, items: { type: Type.STRING } },
            },
            required: [
              'chapterSummaries',
              'importantTopics',
              'keyDefinitions',
              'revisionNotes',
              'qaSet',
              'importantConcepts',
            ],
          },
        });
        const parsed = parseGeminiJson<{
          chapterSummaries?: Array<{ chapter: string; summary: string }>;
          importantTopics?: string[];
          keyDefinitions?: Array<{ term: string; definition: string }>;
          revisionNotes?: string;
          qaSet?: Array<{ question: string; answer: string }>;
          importantConcepts?: string[];
        }>(aiRes.text);

        await db.insert(summaries).values({
          documentId: doc.id,
          userId,
          chapterSummariesJson: parsed.chapterSummaries ?? [],
          importantTopicsJson: parsed.importantTopics ?? [],
          keyDefinitionsJson: parsed.keyDefinitions ?? [],
          revisionNotes: parsed.revisionNotes ?? '',
          qaSetJson: parsed.qaSet ?? [],
          importantConceptsJson: parsed.importantConcepts ?? [],
        });
      }

      await insertNotificationIfNotDuplicate({
        userId,
        category: 'study_plan',
        title: `PDF Intelligence Ready: ${doc.title}`,
        message: `"${doc.title}" has been indexed for RAG Q&A and summarized into revision notes.`,
      });

      return `Processed "${doc.title}" (#${doc.id}) for RAG indexing & study intelligence summary.`;
    }

    case 'recalculate_study_schedule': {
      if (!prefs.autoScheduleEnabled) {
        return 'Skipped study schedule recalculation (disabled in automation preferences).';
      }
      const result = await recalculateStudyScheduleForUser(
        userId,
        payload.triggerReason || 'Automated workflow recalculation'
      );
      return `Created adaptive study plan #${result.studyPlanId} with ${result.sessionCount} prioritized sessions.`;
    }

    case 'generate_practice_quiz': {
      if (!prefs.autoQuizEnabled) {
        return 'Skipped automatic quiz generation (disabled in automation preferences).';
      }
      const quizResult = await generatePracticeQuizForWeakTopic(userId, {
        subjectId: payload.subjectId,
        subjectName: payload.subjectName,
        topic: payload.topic,
      });
      return `Generated practice quiz #${quizResult.quizId} (${quizResult.questionCount} MCQs) on "${quizResult.topic}".`;
    }

    case 'send_attendance_alert': {
      const threshold = Number(rule.conditionValue) || prefs.attendanceThreshold || 75;
      const [attSubjs, attRecs] = await Promise.all([
        db.select().from(attendanceSubjects).where(eq(attendanceSubjects.userId, userId)),
        db.select().from(attendanceRecords).where(eq(attendanceRecords.userId, userId)),
      ]);

      let shortageCount = 0;
      let alertedCount = 0;
      for (const s of attSubjs) {
        const recs = attRecs.filter((r) => r.attendanceSubjectId === s.id);
        const stats = computeSubjectAttendanceStats(recs, Math.max(s.targetPercentage, threshold));
        if (stats.totalClasses > 0 && stats.percentage < threshold) {
          shortageCount += 1;
          const inserted = await insertNotificationIfNotDuplicate({
            userId,
            category: 'deadline',
            title: `Attendance Shortage: ${s.code} (${stats.percentage}%)`,
            message: `${s.name} attendance is ${stats.percentage}% (below ${threshold}%). Attend ${stats.classesNeeded} consecutive class(es) to recover.`,
          });
          if (inserted) alertedCount += 1;
        }
      }

      if (attSubjs.length === 0) {
        return 'No attendance subjects configured yet.';
      }
      return `Evaluated ${attSubjs.length} attendance subjects (${shortageCount} below ${threshold}%); sent ${alertedCount} alerts.`;
    }

    case 'award_milestone_bonus': {
      const streak = await ensureStreakRow(userId);
      const unlocked = await evaluateAndGrantBadges(userId, streak.currentStreak, streak.totalPoints);
      return unlocked.length > 0
        ? `Awarded milestone badges: ${unlocked.join(', ')}.`
        : 'Milestone evaluation complete (no new badges ready).';
    }

    default:
      throw new Error(`Unsupported automation action type: ${rule.actionType}`);
  }
}

export async function executeRuleWithReliability(params: {
  userId: number;
  rule: AutomationRuleRow;
  payload: AutomationEventPayload;
  prefs: AutomationPreferencesRow;
  bypassIdempotency?: boolean;
}): Promise<{
  status: 'completed' | 'failed' | 'skipped_duplicate';
  outputSummary: string;
  errorMessage: string;
  attemptCount: number;
  durationMs: number;
}> {
  const { userId, rule, payload, prefs, bypassIdempotency } = params;
  const startedAt = Date.now();
  const baseKey = buildIdempotencyKey({
    ruleId: rule.id,
    triggerType: rule.triggerType,
    payload,
  });
  const idempotencyKey = bypassIdempotency
    ? `${baseKey}_manual_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`
    : baseKey;

  if (!bypassIdempotency) {
    const existing = await db
      .select({ id: automationRuns.id })
      .from(automationRuns)
      .where(
        and(
          eq(automationRuns.userId, userId),
          eq(automationRuns.idempotencyKey, idempotencyKey)
        )
      )
      .limit(1);

    if (existing.length > 0) {
      return {
        status: 'skipped_duplicate',
        outputSummary: `Skipped duplicate execution (${idempotencyKey}).`,
        errorMessage: '',
        attemptCount: 0,
        durationMs: Date.now() - startedAt,
      };
    }
  }

  let attemptCount = 0;
  let lastErr: unknown = null;
  const maxAttempts = 2;

  for (let i = 1; i <= maxAttempts; i++) {
    attemptCount = i;
    try {
      const outputSummary = await executeRuleAction(userId, rule, payload, prefs);
      const durationMs = Date.now() - startedAt;

      await db.insert(automationRuns).values({
        userId,
        ruleId: rule.id,
        ruleName: rule.name,
        triggerType: rule.triggerType,
        status: 'completed',
        idempotencyKey,
        attemptCount,
        inputSummary: JSON.stringify(payload).slice(0, 300),
        outputSummary: outputSummary.slice(0, 500),
        errorMessage: '',
        durationMs,
      });

      const nextRunAt = computeNextRunDate(rule.scheduleCron);
      await db
        .update(automationRules)
        .set({
          lastRunAt: new Date(),
          nextRunAt,
          runCount: rule.runCount + 1,
          updatedAt: new Date(),
        })
        .where(eq(automationRules.id, rule.id));

      return {
        status: 'completed',
        outputSummary,
        errorMessage: '',
        attemptCount,
        durationMs,
      };
    } catch (err) {
      lastErr = err;
      if (i < maxAttempts) {
        await new Promise((r) => setTimeout(r, 400));
      }
    }
  }

  const errorMessage =
    lastErr instanceof Error ? lastErr.message.slice(0, 500) : String(lastErr).slice(0, 500);
  const durationMs = Date.now() - startedAt;

  await db.insert(automationRuns).values({
    userId,
    ruleId: rule.id,
    ruleName: rule.name,
    triggerType: rule.triggerType,
    status: 'failed',
    idempotencyKey,
    attemptCount,
    inputSummary: JSON.stringify(payload).slice(0, 300),
    outputSummary: '',
    errorMessage,
    durationMs,
  });

  return {
    status: 'failed',
    outputSummary: '',
    errorMessage,
    attemptCount,
    durationMs,
  };
}

export function computeNextRunDate(scheduleCron: string): Date | null {
  if (!scheduleCron || scheduleCron === 'event') return null;
  const now = Date.now();
  if (scheduleCron.includes('*/6')) return new Date(now + 6 * 3600_000);
  if (scheduleCron.includes('*/3')) return new Date(now + 3 * 86400_000);
  return new Date(now + 7 * 86400_000);
}

export async function dispatchAutomationEvent(
  userId: number,
  triggerType: AutomationTriggerType,
  payload: AutomationEventPayload,
  options?: { forceRuleId?: number; bypassIdempotency?: boolean }
): Promise<{
  executed: number;
  completed: number;
  failed: number;
  skipped: number;
}> {
  const { preferences, rules } = await ensureDefaultAutomationSetup(userId);
  const matchingRules = rules.filter((r) => {
    if (options?.forceRuleId) return r.id === options.forceRuleId;
    return r.enabled && r.triggerType === triggerType;
  });

  let executed = 0;
  let completed = 0;
  let failed = 0;
  let skipped = 0;

  for (const rule of matchingRules) {
    const conditionMet =
      options?.forceRuleId !== undefined
        ? true
        : evaluateCondition(rule, payload, preferences.weakTopicThreshold);

    if (!conditionMet) {
      continue;
    }

    executed += 1;
    const result = await executeRuleWithReliability({
      userId,
      rule,
      payload,
      prefs: preferences,
      bypassIdempotency: options?.bypassIdempotency,
    });

    if (result.status === 'completed') completed += 1;
    else if (result.status === 'failed') failed += 1;
    else skipped += 1;
  }

  return { executed, completed, failed, skipped };
}

export async function runScheduledAutomationCycleForUser(userId: number): Promise<{
  executed: number;
  completed: number;
  failed: number;
  skipped: number;
}> {
  const { preferences, rules } = await ensureDefaultAutomationSetup(userId);
  const pendingTasks = await db
    .select()
    .from(tasks)
    .where(and(eq(tasks.userId, userId), eq(tasks.status, 'pending')));

  const deadlineRes = await dispatchAutomationEvent(userId, 'deadline_approaching', {
    hasPendingTasks: pendingTasks.length > 0,
    triggerReason: 'Scheduled deadline monitoring check',
  });

  let executed = deadlineRes.executed;
  let completed = deadlineRes.completed;
  let failed = deadlineRes.failed;
  let skipped = deadlineRes.skipped;

  // Check if auto-quiz frequency interval has elapsed
  const autoQuizRules = rules.filter((r) => r.enabled && r.triggerType === 'low_score_streak');
  if (preferences.autoQuizEnabled && autoQuizRules.length > 0) {
    const cutoff = new Date(Date.now() - preferences.quizFrequencyDays * 86400_000);
    const analysis = await computeAdaptiveAnalysis(userId);
    const lowest = analysis.weakTopics[0];
    if (lowest) {
      for (const r of autoQuizRules) {
        if (!r.lastRunAt || new Date(r.lastRunAt) <= cutoff) {
          const qRes = await executeRuleWithReliability({
            userId,
            rule: r,
            payload: {
              subjectName: lowest.subjectName,
              topic: lowest.topic,
              percentage: lowest.percentage,
              eventRef: `freq_${new Date().toISOString().slice(0, 10)}`,
            },
            prefs: preferences,
          });
          executed += 1;
          if (qRes.status === 'completed') completed += 1;
          else if (qRes.status === 'failed') failed += 1;
          else skipped += 1;
        }
      }
    }
  }

  // Weekly report rule if none exists in the last 7 days
  if (preferences.weeklyReportEnabled) {
    const weekAgo = new Date(Date.now() - 6 * 86400_000);
    const recentReports = await db
      .select({ id: weeklyReports.id })
      .from(weeklyReports)
      .where(and(eq(weeklyReports.userId, userId), gte(weeklyReports.createdAt, weekAgo)))
      .limit(1);

      if (recentReports.length === 0) {
        const weeklyRes = await dispatchAutomationEvent(userId, 'weekly_schedule', {
          triggerReason: 'Automated weekly academic & career progress report',
        });
        executed += weeklyRes.executed;
        completed += weeklyRes.completed;
        failed += weeklyRes.failed;
        skipped += weeklyRes.skipped;
      }
    }

  // Check attendance shortage thresholds
  const attRes = await dispatchAutomationEvent(userId, 'attendance_shortage', {
    triggerReason: 'Scheduled attendance threshold evaluation',
  });
  executed += attRes.executed;
  completed += attRes.completed;
  failed += attRes.failed;
  skipped += attRes.skipped;

  return { executed, completed, failed, skipped };
}
