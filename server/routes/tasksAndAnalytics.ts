import { Router } from 'express';
import type { Response } from 'express';
import { and, desc, eq } from 'drizzle-orm';
import { z } from 'zod';
import type { AuthRequest } from '../middleware/auth.ts';
import { db } from '../../src/db/index.ts';
import {
  activityLogs,
  assignments,
  attendanceRecords,
  attendanceSubjects,
  automationRuns,
  careerProfiles,
  codingQuestions,
  codingSessions,
  documents,
  examSyllabi,
  notifications,
  quizAttempts,
  quizzes,
  resumes,
  studentSubjects,
  subjects,
  tasks,
} from '../../src/db/schema.ts';
import { computeAdaptiveAnalysis } from '../algorithms/adaptiveEngine.ts';
import { computeSubjectAttendanceStats } from '../services/attendanceAnalytics.ts';
import {
  awardActivityPoints,
  getGamificationOverviewForUser,
} from '../services/gamificationService.ts';
import { runAutomationForUser } from '../workers/automationScheduler.ts';

const router = Router();

function buildDefaultWeeklyStudy(): Array<{ date: string; day: string; hours: number }> {
  const weeklyStudy: Array<{ date: string; day: string; hours: number }> = [];
  for (let i = 6; i >= 0; i--) {
    const d = new Date();
    d.setDate(d.getDate() - i);
    weeklyStudy.push({
      date: d.toISOString().slice(0, 10),
      day: d.toLocaleDateString('en-US', { weekday: 'short' }),
      hours: 0,
    });
  }
  return weeklyStudy;
}

export function buildDefaultAdaptiveAnalysis() {
  return {
    formula:
      'PriorityScore = 0.50 × (100 - AvgQuizScore) + 0.25 × DifficultyWeight + 0.15 × PendingTaskRatio + 0.10 × ExamUrgency',
    weights: {
      quizDeficit: 0.5,
      difficulty: 0.25,
      pendingTaskRatio: 0.15,
      examProximity: 0.1,
    },
    overallMeanScore: 0,
    subjectRankings: [],
    weakTopics: [],
    recommendations: [],
    revisionSuggestions: [
      'Complete at least one quiz or add subjects to generate adaptive study recommendations.',
    ],
  };
}

export function buildDefaultAnalyticsOverview() {
  return {
    kpis: {
      totalSubjects: 0,
      totalDocuments: 0,
      pendingTasks: 0,
      completedTasks: 0,
      weeklyStudyHours: 0,
      avgQuizScore: 0,
      completedQuizzes: 0,
    },
    weeklyStudy: buildDefaultWeeklyStudy(),
    quizTrend: [],
    taskBreakdown: [
      { name: 'Completed', value: 0 },
      { name: 'Pending', value: 0 },
    ],
    subjectPerformance: [],
    recentActivities: [],
    adaptive: buildDefaultAdaptiveAnalysis(),
    attendance: {
      avgPercentage: 0,
      totalSubjects: 0,
      shortageSubjectsCount: 0,
      subjectSummaries: [],
    },
    gamification: {
      totalPoints: 0,
      level: 1,
      currentStreak: 0,
      longestStreak: 0,
      weeklyPoints: 0,
      weeklyGoalPoints: 250,
      badgesUnlockedCount: 0,
      totalBadgesCount: 8,
    },
    career: {
      targetRole: 'Not set yet',
      matchScore: 0,
      skillsCount: 0,
      missingSkillsCount: 0,
      resumesCount: 0,
    },
    coding: {
      sessionsCount: 0,
      practiceTotal: 0,
      practiceSolved: 0,
      recentLanguage: null,
    },
    examPrep: {
      syllabiCount: 0,
      avgReadinessScore: 0,
      nearestExam: null,
    },
    recentAutomationRuns: [],
  };
}

// --- Tasks & Assignments ---
router.get('/tasks', async (req: AuthRequest, res: Response) => {
  if (req.user!.id <= 0) {
    res.json({ tasks: [] });
    return;
  }

  try {
    const rows = await db
      .select()
      .from(tasks)
      .where(eq(tasks.userId, req.user!.id))
      .orderBy(tasks.dueDate)
      .limit(100);
    res.json({ tasks: rows });
  } catch (error) {
    console.error('List tasks failed:', error);
    res.json({ tasks: [] });
  }
});

const createTaskSchema = z.object({
  title: z.string().trim().min(1).max(160),
  subjectId: z.number().int().positive().nullable().optional(),
  subjectName: z.string().trim().min(1).max(100),
  description: z.string().trim().max(1000).optional().default(''),
  dueDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  priority: z.enum(['low', 'medium', 'high']).default('medium'),
});

router.post('/tasks', async (req: AuthRequest, res: Response) => {
  const parsed = createTaskSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Invalid task payload.' });
    return;
  }

  try {
    const [created] = await db
      .insert(tasks)
      .values({
        userId: req.user!.id,
        subjectId: parsed.data.subjectId ?? null,
        subjectName: parsed.data.subjectName,
        title: parsed.data.title,
        description: parsed.data.description,
        dueDate: parsed.data.dueDate,
        priority: parsed.data.priority,
        status: 'pending',
      })
      .returning();

    res.status(201).json({ task: created });
  } catch (error) {
    console.error('Create task failed:', error);
    res.status(500).json({ error: 'Failed to create task.' });
  }
});

const updateTaskSchema = z.object({
  title: z.string().trim().min(1).max(160).optional(),
  subjectName: z.string().trim().min(1).max(100).optional(),
  description: z.string().trim().max(1000).optional(),
  dueDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
  priority: z.enum(['low', 'medium', 'high']).optional(),
  status: z.enum(['pending', 'completed']).optional(),
});

router.patch('/tasks/:id', async (req: AuthRequest, res: Response) => {
  const taskId = Number(req.params.id);
  const parsed = updateTaskSchema.safeParse(req.body);
  if (!Number.isInteger(taskId) || taskId <= 0 || !parsed.success) {
    res.status(400).json({ error: 'Invalid task update payload.' });
    return;
  }

  try {
    const [existing] = await db
      .select()
      .from(tasks)
      .where(and(eq(tasks.id, taskId), eq(tasks.userId, req.user!.id)));
    if (!existing) {
      res.status(404).json({ error: 'Task not found.' });
      return;
    }

    const [updated] = await db
      .update(tasks)
      .set({
        ...parsed.data,
        updatedAt: new Date(),
      })
      .where(eq(tasks.id, taskId))
      .returning();

    if (parsed.data.status === 'completed' && existing.status !== 'completed') {
      await db.insert(activityLogs).values({
        userId: req.user!.id,
        actionType: 'task_completed',
        entityType: 'task',
        entityId: taskId,
        summary: `Completed task: ${updated.title}`,
      });

      await awardActivityPoints({
        userId: req.user!.id,
        points: 20,
        eventType: 'task_completed',
        referenceKey: `task_${taskId}`,
        description: `Completed task: ${updated.title}`,
      });
    }

    res.json({ task: updated });
  } catch (error) {
    console.error('Update task failed:', error);
    res.status(500).json({ error: 'Failed to update task.' });
  }
});

router.delete('/tasks/:id', async (req: AuthRequest, res: Response) => {
  const taskId = Number(req.params.id);
  if (!Number.isInteger(taskId) || taskId <= 0) {
    res.status(400).json({ error: 'Invalid task ID.' });
    return;
  }

  try {
    await db
      .delete(tasks)
      .where(and(eq(tasks.id, taskId), eq(tasks.userId, req.user!.id)));
    res.json({ ok: true });
  } catch (error) {
    console.error('Delete task failed:', error);
    res.status(500).json({ error: 'Failed to delete task.' });
  }
});

router.get('/assignments', async (req: AuthRequest, res: Response) => {
  if (req.user!.id <= 0) {
    res.json({ assignments: [] });
    return;
  }

  try {
    const rows = await db
      .select({
        id: assignments.id,
        subjectId: assignments.subjectId,
        title: assignments.title,
        description: assignments.description,
        dueDate: assignments.dueDate,
        maxMarks: assignments.maxMarks,
        createdAt: assignments.createdAt,
        subjectName: subjects.name,
        subjectCode: subjects.code,
      })
      .from(assignments)
      .innerJoin(subjects, eq(assignments.subjectId, subjects.id))
      .orderBy(assignments.dueDate)
      .limit(50);

    res.json({ assignments: rows });
  } catch (error) {
    console.error('List assignments failed:', error);
    res.json({ assignments: [] });
  }
});

// --- Analytics & Adaptive Engine ---
router.get('/analytics/adaptive', async (req: AuthRequest, res: Response) => {
  if (req.user!.id <= 0) {
    res.json(buildDefaultAdaptiveAnalysis());
    return;
  }

  try {
    const analysis = await computeAdaptiveAnalysis(req.user!.id);
    res.json(analysis);
  } catch (error) {
    console.error('Adaptive analysis failed:', error);
    res.json(buildDefaultAdaptiveAnalysis());
  }
});

router.get('/analytics/overview', async (req: AuthRequest, res: Response) => {
  const userId = req.user!.id;
  if (userId <= 0) {
    res.json(buildDefaultAnalyticsOverview());
    return;
  }
  try {
    const [
      enrollments,
      docs,
      userTasks,
      attemptRows,
      quizRows,
      logs,
      adaptive,
      attSubjects,
      attRecords,
      gamification,
      careerRows,
      resumeRows,
      codingSessRows,
      codingQuestRows,
      syllabiRows,
      recentRuns,
    ] = await Promise.all([
      db.select().from(studentSubjects).where(eq(studentSubjects.userId, userId)),
      db.select({ id: documents.id }).from(documents).where(eq(documents.userId, userId)),
      db.select().from(tasks).where(eq(tasks.userId, userId)),
      db
        .select()
        .from(quizAttempts)
        .where(eq(quizAttempts.userId, userId))
        .orderBy(desc(quizAttempts.id)),
      db.select().from(quizzes).where(eq(quizzes.userId, userId)),
      db
        .select()
        .from(activityLogs)
        .where(eq(activityLogs.userId, userId))
        .orderBy(desc(activityLogs.createdAt))
        .limit(60),
      computeAdaptiveAnalysis(userId),
      db.select().from(attendanceSubjects).where(eq(attendanceSubjects.userId, userId)),
      db.select().from(attendanceRecords).where(eq(attendanceRecords.userId, userId)),
      getGamificationOverviewForUser(userId),
      db.select().from(careerProfiles).where(eq(careerProfiles.userId, userId)),
      db
        .select({ id: resumes.id, matchScore: resumes.matchScore })
        .from(resumes)
        .where(eq(resumes.userId, userId))
        .orderBy(desc(resumes.createdAt)),
      db
        .select()
        .from(codingSessions)
        .where(eq(codingSessions.userId, userId))
        .orderBy(desc(codingSessions.createdAt)),
      db.select().from(codingQuestions).where(eq(codingQuestions.userId, userId)),
      db
        .select()
        .from(examSyllabi)
        .where(eq(examSyllabi.userId, userId))
        .orderBy(examSyllabi.examDate),
      db
        .select()
        .from(automationRuns)
        .where(eq(automationRuns.userId, userId))
        .orderBy(desc(automationRuns.executedAt))
        .limit(5),
    ]);

    const pendingTasks = userTasks.filter((t) => t.status === 'pending').length;
    const completedTasks = userTasks.filter((t) => t.status === 'completed').length;

    // Weekly study hours (last 7 days)
    const weeklyStudy: Array<{ date: string; day: string; hours: number }> = [];
    for (let i = 6; i >= 0; i--) {
      const d = new Date();
      d.setDate(d.getDate() - i);
      const iso = d.toISOString().slice(0, 10);
      const day = d.toLocaleDateString('en-US', { weekday: 'short' });
      const hours = logs
        .filter((l) => new Date(l.createdAt).toISOString().slice(0, 10) === iso)
        .reduce((acc, l) => acc + Number(l.hoursLogged || 0), 0);
      weeklyStudy.push({ date: iso, day, hours: Number(hours.toFixed(2)) });
    }

    const totalWeeklyHours = Number(
      weeklyStudy.reduce((acc, d) => acc + d.hours, 0).toFixed(1)
    );

    const quizMap = new Map(quizRows.map((q) => [q.id, q]));
    const completedAttempts = attemptRows.filter((a) => a.status === 'completed');
    const quizTrend = completedAttempts
      .slice(0, 10)
      .reverse()
      .map((a) => {
        const q = quizMap.get(a.quizId);
        return {
          topic: q?.topic ?? `Quiz #${a.quizId}`,
          subject: q?.subjectName ?? 'General',
          percentage: Math.round(a.percentage),
          score: a.score,
          totalQuestions: a.totalQuestions,
        };
      });

    const avgQuizScore =
      completedAttempts.length > 0
        ? Math.round(
            completedAttempts.reduce((acc, a) => acc + Number(a.percentage || 0), 0) /
              completedAttempts.length
          )
        : 0;

    const attendanceSubjectSummaries = attSubjects.map((sub) => {
      const stats = computeSubjectAttendanceStats(
        attRecords.filter((r) => r.attendanceSubjectId === sub.id),
        sub.targetPercentage
      );
      return {
        id: sub.id,
        subjectName: sub.name,
        subjectCode: sub.code,
        targetPercentage: sub.targetPercentage,
        ...stats,
      };
    });

    const subjectsWithClasses = attendanceSubjectSummaries.filter((s) => s.totalClasses > 0);
    const avgAttendancePct =
      subjectsWithClasses.length > 0
        ? Number(
            (
              subjectsWithClasses.reduce((acc, s) => acc + s.percentage, 0) /
              subjectsWithClasses.length
            ).toFixed(1)
          )
        : 100;

    const careerProfile = careerRows[0] ?? null;
    const latestResume = resumeRows[0] ?? null;
    const avgReadinessScore =
      syllabiRows.length > 0
        ? Number(
            (
              syllabiRows.reduce((acc, s) => acc + Number(s.readinessScore || 0), 0) /
              syllabiRows.length
            ).toFixed(1)
          )
        : 0;

    const upcomingSyllabi = syllabiRows.filter((s) => Boolean(s.examDate));

    res.json({
      kpis: {
        totalSubjects: enrollments.length,
        totalDocuments: docs.length,
        pendingTasks,
        completedTasks,
        weeklyStudyHours: totalWeeklyHours,
        avgQuizScore,
        completedQuizzes: completedAttempts.length,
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
      recentActivities: logs.slice(0, 10),
      adaptive,
      attendance: {
        avgPercentage: avgAttendancePct,
        totalSubjects: attSubjects.length,
        shortageSubjectsCount: attendanceSubjectSummaries.filter((s) => s.shortage).length,
        subjectSummaries: attendanceSubjectSummaries.slice(0, 4),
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
        targetRole: careerProfile?.targetRole ?? 'Not set yet',
        matchScore: latestResume?.matchScore ?? 0,
        skillsCount: careerProfile?.currentSkillsJson?.length ?? 0,
        missingSkillsCount: careerProfile?.missingSkillsJson?.length ?? 0,
        resumesCount: resumeRows.length,
      },
      coding: {
        sessionsCount: codingSessRows.length,
        practiceTotal: codingQuestRows.length,
        practiceSolved: codingQuestRows.filter((q) => q.completed).length,
        recentLanguage: codingSessRows[0]?.language ?? null,
      },
      examPrep: {
        syllabiCount: syllabiRows.length,
        avgReadinessScore,
        nearestExam: upcomingSyllabi[0]
          ? {
              subjectName: upcomingSyllabi[0].subjectName,
              examDate: upcomingSyllabi[0].examDate,
              readinessScore: upcomingSyllabi[0].readinessScore,
            }
          : null,
      },
      recentAutomationRuns: recentRuns,
    });
  } catch (error) {
    console.error('Analytics overview failed:', error);
    res.json(buildDefaultAnalyticsOverview());
  }
});

const logStudySchema = z.object({
  subjectName: z.string().trim().min(1).max(100),
  hours: z.number().min(0.25).max(16),
  notes: z.string().trim().max(300).optional().default(''),
});

router.post('/analytics/log-study', async (req: AuthRequest, res: Response) => {
  const parsed = logStudySchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Invalid study log payload.' });
    return;
  }

  try {
    const [created] = await db
      .insert(activityLogs)
      .values({
        userId: req.user!.id,
        actionType: 'study_session',
        entityType: 'study_log',
        summary: `Studied ${parsed.data.subjectName} (${parsed.data.hours}h)${
          parsed.data.notes ? ` — ${parsed.data.notes}` : ''
        }`,
        hoursLogged: parsed.data.hours,
      })
      .returning();

    res.status(201).json({ log: created });
  } catch (error) {
    console.error('Log study failed:', error);
    res.status(500).json({ error: 'Failed to log study session.' });
  }
});

// --- Notifications & Automation ---
router.get('/notifications', async (req: AuthRequest, res: Response) => {
  if (req.user!.id <= 0) {
    res.json({ notifications: [] });
    return;
  }

  try {
    const rows = await db
      .select()
      .from(notifications)
      .where(eq(notifications.userId, req.user!.id))
      .orderBy(desc(notifications.createdAt))
      .limit(50);

    res.json({ notifications: rows });
  } catch (error) {
    console.error('List notifications failed:', error);
    res.json({ notifications: [] });
  }
});

router.patch('/notifications/:id/read', async (req: AuthRequest, res: Response) => {
  const id = Number(req.params.id);
  if (!Number.isInteger(id) || id <= 0) {
    res.status(400).json({ error: 'Invalid notification ID.' });
    return;
  }

  try {
    const [updated] = await db
      .update(notifications)
      .set({ isRead: true })
      .where(and(eq(notifications.id, id), eq(notifications.userId, req.user!.id)))
      .returning();

    res.json({ notification: updated });
  } catch (error) {
    console.error('Mark notification read failed:', error);
    res.status(500).json({ error: 'Failed to update notification.' });
  }
});

router.post('/notifications/mark-all-read', async (req: AuthRequest, res: Response) => {
  try {
    await db
      .update(notifications)
      .set({ isRead: true })
      .where(eq(notifications.userId, req.user!.id));
    res.json({ ok: true });
  } catch (error) {
    console.error('Mark all notifications read failed:', error);
    res.status(500).json({ error: 'Failed to mark notifications as read.' });
  }
});

router.post('/notifications/run-automation', async (req: AuthRequest, res: Response) => {
  try {
    const result = await runAutomationForUser(req.user!.id);
    res.json(result);
  } catch (error) {
    console.error('Automation run failed:', error);
    res.status(500).json({ error: 'Failed to execute automation scheduler.' });
  }
});

export default router;
