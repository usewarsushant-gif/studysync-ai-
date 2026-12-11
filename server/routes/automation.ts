import { Router } from 'express';
import type { Response } from 'express';
import { and, desc, eq } from 'drizzle-orm';
import { z } from 'zod';
import { requireRole, type AuthRequest } from '../middleware/auth.ts';
import { db } from '../../src/db/index.ts';
import {
  attendanceRecords,
  attendanceSubjects,
  automationPreferences,
  automationRules,
  automationRuns,
  documents,
  quizAttempts,
  quizzes,
  revisionQueue,
  tasks,
  users,
  weeklyReports,
} from '../../src/db/schema.ts';
import { computeSubjectAttendanceStats } from '../services/attendanceAnalytics.ts';
import {
  computeNextRunDate,
  dispatchAutomationEvent,
  ensureDefaultAutomationSetup,
  generatePracticeQuizForWeakTopic,
  generateWeeklyReportForUser,
  recalculateStudyScheduleForUser,
  runScheduledAutomationCycleForUser,
  type AutomationEventPayload,
  type AutomationTriggerType,
} from '../services/automationEngine.ts';
import { formatGeminiError } from '../services/geminiClient.ts';

const router = Router();

router.get('/automation/dashboard', async (req: AuthRequest, res: Response) => {
  const userId = req.user!.id;
  try {
    const { preferences, rules } = await ensureDefaultAutomationSetup(userId);
    const [runs, reports, revisions] = await Promise.all([
      db
        .select()
        .from(automationRuns)
        .where(eq(automationRuns.userId, userId))
        .orderBy(desc(automationRuns.executedAt))
        .limit(40),
      db
        .select()
        .from(weeklyReports)
        .where(eq(weeklyReports.userId, userId))
        .orderBy(desc(weeklyReports.createdAt))
        .limit(12),
      db
        .select()
        .from(revisionQueue)
        .where(eq(revisionQueue.userId, userId))
        .orderBy(desc(revisionQueue.priorityScore), desc(revisionQueue.updatedAt))
        .limit(30),
    ]);

    const activeRules = rules.filter((r) => r.enabled).length;
    const completedRuns = runs.filter((r) => r.status === 'completed').length;
    const failedRuns = runs.filter((r) => r.status === 'failed').length;
    const pendingRevisions = revisions.filter((r) => r.status !== 'completed').length;

    const upcomingActions = rules
      .filter((r) => r.enabled)
      .map((r) => ({
        ruleId: r.id,
        ruleName: r.name,
        triggerType: r.triggerType,
        actionType: r.actionType,
        scheduleCron: r.scheduleCron,
        mode: r.scheduleCron === 'event' ? 'Event-Driven' : 'Scheduled',
        nextRunAt: r.nextRunAt ? r.nextRunAt.toISOString() : null,
        lastRunAt: r.lastRunAt ? r.lastRunAt.toISOString() : null,
      }));

    res.json({
      preferences,
      rules,
      runs,
      stats: {
        activeRules,
        totalRules: rules.length,
        completedRuns,
        failedRuns,
        pendingRevisions,
      },
      upcomingActions,
      weeklyReports: reports,
      revisionQueue: revisions,
    });
  } catch (error) {
    console.error('Load automation dashboard failed:', error);
    res.status(500).json({ error: 'Failed to load automation dashboard.' });
  }
});

const createRuleSchema = z.object({
  name: z.string().trim().min(2).max(120),
  description: z.string().trim().max(400).optional().default(''),
  triggerType: z.enum([
    'quiz_submitted',
    'deadline_approaching',
    'weekly_schedule',
    'pdf_uploaded',
    'schedule_change',
    'low_score_streak',
    'attendance_shortage',
    'milestone_reached',
  ]),
  conditionField: z.enum([
    'score_below',
    'attendance_below',
    'task_incomplete',
    'weekly_data_ready',
    'pdf_processed',
    'exam_changed',
    'always',
  ]),
  conditionOperator: z.enum(['lt', 'lte', 'eq']).default('lt'),
  conditionValue: z.string().trim().min(1).max(60).default('50'),
  actionType: z.enum([
    'adaptive_revision_and_notify',
    'send_deadline_reminder',
    'generate_weekly_report',
    'summarize_and_index_pdf',
    'recalculate_study_schedule',
    'generate_practice_quiz',
    'send_attendance_alert',
    'award_milestone_bonus',
  ]),
  scheduleCron: z.string().trim().min(1).max(40).default('event'),
  enabled: z.boolean().optional().default(true),
});

router.post('/automation/rules', async (req: AuthRequest, res: Response) => {
  const parsed = createRuleSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({
      error: 'Invalid automation rule specification.',
      details: parsed.error.flatten().fieldErrors,
    });
    return;
  }

  try {
    const [created] = await db
      .insert(automationRules)
      .values({
        userId: req.user!.id,
        name: parsed.data.name,
        description: parsed.data.description,
        triggerType: parsed.data.triggerType,
        conditionField: parsed.data.conditionField,
        conditionOperator: parsed.data.conditionOperator,
        conditionValue: parsed.data.conditionValue,
        actionType: parsed.data.actionType,
        actionConfigJson: {},
        enabled: parsed.data.enabled,
        scheduleCron: parsed.data.scheduleCron,
        nextRunAt: computeNextRunDate(parsed.data.scheduleCron),
      })
      .returning();

    res.status(201).json({ rule: created });
  } catch (error) {
    console.error('Create automation rule failed:', error);
    res.status(500).json({ error: 'Failed to create workflow rule.' });
  }
});

const patchRuleSchema = z.object({
  name: z.string().trim().min(2).max(120).optional(),
  description: z.string().trim().max(400).optional(),
  enabled: z.boolean().optional(),
  conditionValue: z.string().trim().min(1).max(60).optional(),
});

router.patch('/automation/rules/:id', async (req: AuthRequest, res: Response) => {
  const id = Number(req.params.id);
  const parsed = patchRuleSchema.safeParse(req.body);
  if (!Number.isInteger(id) || id <= 0 || !parsed.success) {
    res.status(400).json({ error: 'Invalid workflow rule update.' });
    return;
  }

  try {
    const [updated] = await db
      .update(automationRules)
      .set({
        ...parsed.data,
        updatedAt: new Date(),
      })
      .where(and(eq(automationRules.id, id), eq(automationRules.userId, req.user!.id)))
      .returning();

    if (!updated) {
      res.status(404).json({ error: 'Workflow rule not found.' });
      return;
    }

    res.json({ rule: updated });
  } catch (error) {
    console.error('Update automation rule failed:', error);
    res.status(500).json({ error: 'Failed to update workflow rule.' });
  }
});

router.delete('/automation/rules/:id', async (req: AuthRequest, res: Response) => {
  const id = Number(req.params.id);
  if (!Number.isInteger(id) || id <= 0) {
    res.status(400).json({ error: 'Invalid workflow rule ID.' });
    return;
  }

  try {
    const deleted = await db
      .delete(automationRules)
      .where(and(eq(automationRules.id, id), eq(automationRules.userId, req.user!.id)))
      .returning({ id: automationRules.id });

    if (deleted.length === 0) {
      res.status(404).json({ error: 'Workflow rule not found.' });
      return;
    }

    res.json({ ok: true });
  } catch (error) {
    console.error('Delete automation rule failed:', error);
    res.status(500).json({ error: 'Failed to delete workflow rule.' });
  }
});

router.post('/automation/rules/:id/execute', async (req: AuthRequest, res: Response) => {
  const id = Number(req.params.id);
  const userId = req.user!.id;
  if (!Number.isInteger(id) || id <= 0) {
    res.status(400).json({ error: 'Invalid workflow rule ID.' });
    return;
  }

  try {
    const [rule] = await db
      .select()
      .from(automationRules)
      .where(and(eq(automationRules.id, id), eq(automationRules.userId, userId)));

    if (!rule) {
      res.status(404).json({ error: 'Workflow rule not found.' });
      return;
    }

    // Build realistic context payload from user's real PostgreSQL data
    const payload: AutomationEventPayload = {
      triggerReason: `Manual workflow trigger: ${rule.name}`,
    };

    if (rule.triggerType === 'quiz_submitted' || rule.triggerType === 'low_score_streak') {
      const [latestAttempt] = await db
        .select()
        .from(quizAttempts)
        .where(and(eq(quizAttempts.userId, userId), eq(quizAttempts.status, 'completed')))
        .orderBy(desc(quizAttempts.id))
        .limit(1);

      if (latestAttempt) {
        const [qz] = await db
          .select()
          .from(quizzes)
          .where(eq(quizzes.id, latestAttempt.quizId));
        payload.quizId = latestAttempt.quizId;
        payload.attemptId = latestAttempt.id;
        payload.subjectId = qz?.subjectId ?? null;
        payload.subjectName = qz?.subjectName ?? 'Operating Systems';
        payload.topic = qz?.topic ?? 'Process Synchronization';
        payload.percentage = latestAttempt.percentage;
      } else {
        payload.subjectName = 'Operating Systems';
        payload.topic = 'Process Synchronization & Deadlocks';
        payload.percentage = 40;
      }
    } else if (rule.triggerType === 'pdf_uploaded') {
      const [latestDoc] = await db
        .select()
        .from(documents)
        .where(eq(documents.userId, userId))
        .orderBy(desc(documents.createdAt))
        .limit(1);
      if (latestDoc) {
        payload.documentId = latestDoc.id;
        payload.documentTitle = latestDoc.title;
      }
    } else if (rule.triggerType === 'deadline_approaching') {
      const pending = await db
        .select({ id: tasks.id })
        .from(tasks)
        .where(and(eq(tasks.userId, userId), eq(tasks.status, 'pending')))
        .limit(1);
      payload.hasPendingTasks = pending.length > 0;
    } else if (rule.triggerType === 'attendance_shortage') {
      const [attSubjects, attRecs] = await Promise.all([
        db.select().from(attendanceSubjects).where(eq(attendanceSubjects.userId, userId)),
        db.select().from(attendanceRecords).where(eq(attendanceRecords.userId, userId)),
      ]);
      const lowest = attSubjects
        .map((sub) => ({
          sub,
          stats: computeSubjectAttendanceStats(
            attRecs.filter((r) => r.attendanceSubjectId === sub.id),
            sub.targetPercentage
          ),
        }))
        .sort((a, b) => a.stats.percentage - b.stats.percentage)[0];
      if (lowest) {
        payload.subjectName = lowest.sub.name;
        payload.attendancePercentage = lowest.stats.percentage;
        payload.classesNeeded = lowest.stats.classesNeeded;
      } else {
        payload.subjectName = 'Operating Systems';
        payload.attendancePercentage = 70;
        payload.classesNeeded = 3;
      }
    }

    const result = await dispatchAutomationEvent(
      userId,
      rule.triggerType as AutomationTriggerType,
      payload,
      {
        forceRuleId: rule.id,
        bypassIdempotency: true,
      }
    );

    res.json({ result });
  } catch (error) {
    console.error('Manual rule execution failed:', error);
    const formatted = formatGeminiError(error);
    res.status(formatted.status).json({ error: formatted.message });
  }
});

router.post('/automation/run-cycle', async (req: AuthRequest, res: Response) => {
  try {
    const result = await runScheduledAutomationCycleForUser(req.user!.id);
    res.json(result);
  } catch (error) {
    console.error('Scheduled cycle failed:', error);
    res.status(500).json({ error: 'Failed to execute scheduled automation cycle.' });
  }
});

const preferencesSchema = z.object({
  autoScheduleEnabled: z.boolean().optional(),
  deadlineReminderDaysJson: z.array(z.number().int().min(1).max(30)).max(5).optional(),
  customReminderDays: z.number().int().min(1).max(30).optional(),
  autoQuizEnabled: z.boolean().optional(),
  quizFrequencyDays: z.number().int().min(1).max(30).optional(),
  weakTopicThreshold: z.number().int().min(20).max(95).optional(),
  weeklyReportEnabled: z.boolean().optional(),
  autoPdfIntelligence: z.boolean().optional(),
  attendanceThreshold: z.number().int().min(50).max(95).optional(),
});

router.patch('/automation/preferences', async (req: AuthRequest, res: Response) => {
  const parsed = preferencesSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Invalid automation preferences payload.' });
    return;
  }

  try {
    await ensureDefaultAutomationSetup(req.user!.id);
    const [updated] = await db
      .update(automationPreferences)
      .set({
        ...parsed.data,
        updatedAt: new Date(),
      })
      .where(eq(automationPreferences.userId, req.user!.id))
      .returning();

    res.json({ preferences: updated });
  } catch (error) {
    console.error('Update automation preferences failed:', error);
    res.status(500).json({ error: 'Failed to update automation preferences.' });
  }
});

router.post('/automation/reports/generate', async (req: AuthRequest, res: Response) => {
  try {
    const { report } = await generateWeeklyReportForUser(req.user!.id);
    res.status(201).json({ report });
  } catch (err) {
    const formatted = formatGeminiError(err);
    res.status(formatted.status).json({ error: formatted.message });
  }
});

router.post('/automation/schedules/recalculate', async (req: AuthRequest, res: Response) => {
  try {
    const result = await recalculateStudyScheduleForUser(
      req.user!.id,
      'Manual adaptive schedule recalculation'
    );
    res.status(201).json(result);
  } catch (err) {
    const formatted = formatGeminiError(err);
    res.status(formatted.status).json({ error: formatted.message });
  }
});

router.post('/automation/quizzes/generate-weak', async (req: AuthRequest, res: Response) => {
  try {
    const result = await generatePracticeQuizForWeakTopic(req.user!.id);
    res.status(201).json(result);
  } catch (err) {
    const formatted = formatGeminiError(err);
    res.status(formatted.status).json({ error: formatted.message });
  }
});

const revisionStatusSchema = z.object({
  status: z.enum(['pending', 'in_progress', 'completed']),
});

router.patch('/automation/revisions/:id', async (req: AuthRequest, res: Response) => {
  const id = Number(req.params.id);
  const parsed = revisionStatusSchema.safeParse(req.body);
  if (!Number.isInteger(id) || id <= 0 || !parsed.success) {
    res.status(400).json({ error: 'Invalid revision status update.' });
    return;
  }

  try {
    const [updated] = await db
      .update(revisionQueue)
      .set({
        status: parsed.data.status,
        updatedAt: new Date(),
      })
      .where(and(eq(revisionQueue.id, id), eq(revisionQueue.userId, req.user!.id)))
      .returning();

    if (!updated) {
      res.status(404).json({ error: 'Revision item not found.' });
      return;
    }

    res.json({ revision: updated });
  } catch (error) {
    console.error('Update revision status failed:', error);
    res.status(500).json({ error: 'Failed to update revision item.' });
  }
});

// Faculty / Admin audit view across users
router.get(
  '/automation/admin/runs',
  requireRole(['faculty', 'admin']),
  async (_req: AuthRequest, res: Response) => {
    try {
      const runs = await db
        .select({
          id: automationRuns.id,
          userId: automationRuns.userId,
          userName: users.displayName,
          userEmail: users.email,
          ruleName: automationRuns.ruleName,
          triggerType: automationRuns.triggerType,
          status: automationRuns.status,
          attemptCount: automationRuns.attemptCount,
          outputSummary: automationRuns.outputSummary,
          errorMessage: automationRuns.errorMessage,
          durationMs: automationRuns.durationMs,
          executedAt: automationRuns.executedAt,
        })
        .from(automationRuns)
        .innerJoin(users, eq(automationRuns.userId, users.id))
        .orderBy(desc(automationRuns.executedAt))
        .limit(50);

      res.json({ runs });
    } catch (error) {
      console.error('Admin automation audit fetch failed:', error);
      res.status(500).json({ error: 'Failed to fetch platform automation runs.' });
    }
  }
);

export default router;
