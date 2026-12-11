import { Router } from 'express';
import type { Response } from 'express';
import { eq } from 'drizzle-orm';
import { z } from 'zod';
import { db } from '../../src/db/index.ts';
import { automationPreferences } from '../../src/db/schema.ts';
import type { AuthRequest } from '../middleware/auth.ts';
import {
  askLearningCoachForUser,
  generateRecommendationsForUser,
  generateRoadmapForUser,
  generateWeeklyReportForUser,
  getAnalysisHistoryForUser,
  getCoachHistoryForUser,
  getInsightsForUser,
  getLearningTwinOverview,
  getRecommendationsForUser,
  getRevisionSessionsForUser,
  getRoadmapsForUser,
  getStrengthsForUser,
  getStudentProfileDetails,
  getWeaknessesForUser,
  getWeeklyReportsForUser,
  markInsightReadForUser,
  normalizeWeights,
  runLearningTwinAnalysis,
  scheduleSpacedRevisionsForUser,
  updateRecommendationStatusForUser,
  updateRevisionSessionForUser,
  updateRoadmapForUser,
  updateRoadmapTopicForUser,
} from '../services/learningTwinEngine.ts';

const router = Router();

function parsePositiveInt(raw: string | string[] | undefined): number | null {
  if (typeof raw !== 'string') return null;
  const n = Number(raw);
  return Number.isInteger(n) && n > 0 ? n : null;
}

function parsePagination(query: Record<string, unknown>): { limit: number; offset: number } {
  const rawLimit = Number(query.limit ?? 20);
  const rawOffset = Number(query.offset ?? 0);
  const limit = Number.isFinite(rawLimit) ? Math.max(1, Math.min(100, Math.floor(rawLimit))) : 20;
  const offset = Number.isFinite(rawOffset) ? Math.max(0, Math.floor(rawOffset)) : 0;
  return { limit, offset };
}

router.get('/learning-twin/overview', async (req: AuthRequest, res: Response) => {
  try {
    const data = await getLearningTwinOverview(req.user!.id);
    res.json(data);
  } catch (error) {
    console.error('Learning Twin overview failed:', error);
    res.status(500).json({ error: 'Failed to load AI Learning Twin overview.' });
  }
});

router.get('/learning-twin/profile', async (req: AuthRequest, res: Response) => {
  try {
    const data = await getStudentProfileDetails(req.user!.id);
    res.json(data);
  } catch (error) {
    console.error('Learning Twin profile failed:', error);
    res.status(500).json({ error: 'Failed to load student learning profile.' });
  }
});

const updateWeightsSchema = z.object({
  weights: z
    .object({
      quizAccuracy: z.number().min(0).max(1),
      recentPerformance: z.number().min(0).max(1),
      revisionPerformance: z.number().min(0).max(1),
      topicCompletion: z.number().min(0).max(1),
    })
    .optional(),
  weakThreshold: z.number().int().min(30).max(90).optional(),
  revisionIntervals: z.array(z.number().int().min(1).max(90)).min(1).max(6).optional(),
});

router.patch('/learning-twin/profile/weights', async (req: AuthRequest, res: Response) => {
  const parsed = updateWeightsSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Invalid scoring weights or thresholds.', details: parsed.error.flatten() });
    return;
  }

  const userId = req.user!.id;
  try {
    if (
      typeof parsed.data.weakThreshold === 'number' ||
      Array.isArray(parsed.data.revisionIntervals)
    ) {
      await db
        .insert(automationPreferences)
        .values({
          userId,
          learningTwinThreshold: parsed.data.weakThreshold ?? 60,
          revisionIntervalsJson: parsed.data.revisionIntervals ?? [1, 3, 7, 14],
          updatedAt: new Date(),
        })
        .onConflictDoUpdate({
          target: automationPreferences.userId,
          set: {
            ...(typeof parsed.data.weakThreshold === 'number'
              ? { learningTwinThreshold: parsed.data.weakThreshold }
              : {}),
            ...(Array.isArray(parsed.data.revisionIntervals)
              ? { revisionIntervalsJson: parsed.data.revisionIntervals }
              : {}),
            updatedAt: new Date(),
          },
        });
    }

    const result = await runLearningTwinAnalysis(userId, {
      triggerSource: 'manual',
      weights: parsed.data.weights ? normalizeWeights(parsed.data.weights) : null,
      weakThreshold: parsed.data.weakThreshold ?? null,
    });
    res.json(result);
  } catch (error) {
    console.error('Update learning twin weights failed:', error);
    res.status(500).json({ error: 'Failed to update Learning Twin scoring configuration.' });
  }
});

router.get('/learning-twin/strengths', async (req: AuthRequest, res: Response) => {
  try {
    const strengths = await getStrengthsForUser(req.user!.id);
    res.json({ strengths, count: strengths.length });
  } catch (error) {
    console.error('Load strengths failed:', error);
    res.status(500).json({ error: 'Failed to load strong topics.' });
  }
});

router.get('/learning-twin/weaknesses', async (req: AuthRequest, res: Response) => {
  try {
    const weaknesses = await getWeaknessesForUser(req.user!.id);
    res.json({ weaknesses, count: weaknesses.length });
  } catch (error) {
    console.error('Load weaknesses failed:', error);
    res.status(500).json({ error: 'Failed to load weak/developing topics.' });
  }
});

const analyzeBodySchema = z
  .object({
    triggerSource: z
      .enum(['manual', 'quiz_submitted', 'revision_completed', 'scheduled'])
      .optional(),
    weights: z
      .object({
        quizAccuracy: z.number().min(0).max(1),
        recentPerformance: z.number().min(0).max(1),
        revisionPerformance: z.number().min(0).max(1),
        topicCompletion: z.number().min(0).max(1),
      })
      .optional(),
    weakThreshold: z.number().int().min(30).max(90).optional(),
  })
  .optional();

router.post('/learning-twin/analyze', async (req: AuthRequest, res: Response) => {
  const parsed = analyzeBodySchema.safeParse(req.body ?? {});
  if (!parsed.success) {
    res.status(400).json({ error: 'Invalid analysis configuration.', details: parsed.error.flatten() });
    return;
  }

  try {
    const result = await runLearningTwinAnalysis(req.user!.id, {
      triggerSource: parsed.data?.triggerSource ?? 'manual',
      weights: parsed.data?.weights ?? null,
      weakThreshold: parsed.data?.weakThreshold ?? null,
    });
    res.json(result);
  } catch (error) {
    console.error('Learning Twin analyze failed:', error);
    res.status(500).json({ error: 'Failed to execute Learning Twin analysis.' });
  }
});

router.get('/learning-twin/roadmap', async (req: AuthRequest, res: Response) => {
  try {
    const roadmaps = await getRoadmapsForUser(req.user!.id);
    res.json({ roadmaps });
  } catch (error) {
    console.error('Load roadmaps failed:', error);
    res.status(500).json({ error: 'Failed to load learning roadmaps.' });
  }
});

const generateRoadmapSchema = z.object({
  subjectId: z.number().int().positive().nullable().optional(),
  subjectName: z.string().trim().min(1).max(120),
  title: z.string().trim().max(160).optional(),
  dailyAvailabilityHours: z.number().min(0.5).max(12).optional().default(2),
  targetCompletionDate: z
    .string()
    .regex(/^\d{4}-\d{2}-\d{2}$/)
    .optional(),
  topics: z.array(z.string().trim().min(1).max(160)).max(30).optional(),
});

router.post('/learning-twin/generate-roadmap', async (req: AuthRequest, res: Response) => {
  const parsed = generateRoadmapSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Invalid roadmap generation request.', details: parsed.error.flatten() });
    return;
  }

  try {
    const roadmap = await generateRoadmapForUser(req.user!.id, parsed.data);
    res.status(201).json({ roadmap });
  } catch (error) {
    console.error('Generate roadmap failed:', error);
    res.status(500).json({ error: 'Failed to generate adaptive learning roadmap.' });
  }
});

const updateRoadmapSchema = z.object({
  status: z.enum(['draft', 'approved', 'active', 'completed']).optional(),
  title: z.string().trim().min(2).max(160).optional(),
  dailyAvailabilityHours: z.number().min(0.5).max(12).optional(),
  targetCompletionDate: z
    .string()
    .regex(/^(\d{4}-\d{2}-\d{2})?$/)
    .optional(),
});

router.patch('/learning-twin/roadmap/:roadmapId', async (req: AuthRequest, res: Response) => {
  const roadmapId = parsePositiveInt(req.params.roadmapId);
  if (!roadmapId) {
    res.status(400).json({ error: 'Invalid roadmap ID.' });
    return;
  }
  const parsed = updateRoadmapSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Invalid roadmap update payload.', details: parsed.error.flatten() });
    return;
  }

  try {
    const updated = await updateRoadmapForUser(req.user!.id, roadmapId, parsed.data);
    if (!updated) {
      res.status(404).json({ error: 'Learning roadmap not found.' });
      return;
    }
    res.json({ roadmap: updated });
  } catch (error) {
    console.error('Update roadmap failed:', error);
    res.status(500).json({ error: 'Failed to update learning roadmap.' });
  }
});

const updateRoadmapTopicSchema = z.object({
  completed: z.boolean().optional(),
  sequenceOrder: z.number().int().min(1).max(200).optional(),
  priorityLevel: z.enum(['high', 'medium', 'low']).optional(),
  estimatedHours: z.number().min(0.5).max(40).optional(),
  notes: z.string().trim().max(500).optional(),
});

router.patch(
  '/learning-twin/roadmap/:roadmapId/topics/:topicId',
  async (req: AuthRequest, res: Response) => {
    const roadmapId = parsePositiveInt(req.params.roadmapId);
    const topicId = parsePositiveInt(req.params.topicId);
    if (!roadmapId || !topicId) {
      res.status(400).json({ error: 'Invalid roadmap or topic ID.' });
      return;
    }
    const parsed = updateRoadmapTopicSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Invalid roadmap topic update.', details: parsed.error.flatten() });
      return;
    }

    try {
      const updated = await updateRoadmapTopicForUser(req.user!.id, roadmapId, topicId, parsed.data);
      if (!updated) {
        res.status(404).json({ error: 'Roadmap topic not found.' });
        return;
      }
      res.json(updated);
    } catch (error) {
      console.error('Update roadmap topic failed:', error);
      res.status(500).json({ error: 'Failed to update roadmap topic.' });
    }
  }
);

router.get('/learning-twin/recommendations', async (req: AuthRequest, res: Response) => {
  const status = typeof req.query.status === 'string' ? req.query.status : undefined;
  try {
    const recommendations = await getRecommendationsForUser(req.user!.id, status);
    res.json({ recommendations });
  } catch (error) {
    console.error('Load recommendations failed:', error);
    res.status(500).json({ error: 'Failed to load learning recommendations.' });
  }
});

const generateRecsSchema = z
  .object({
    useGemini: z.boolean().optional().default(false),
  })
  .optional();

router.post('/learning-twin/recommendations/generate', async (req: AuthRequest, res: Response) => {
  const parsed = generateRecsSchema.safeParse(req.body ?? {});
  if (!parsed.success) {
    res.status(400).json({ error: 'Invalid request body.' });
    return;
  }

  try {
    const recommendations = await generateRecommendationsForUser(
      req.user!.id,
      Boolean(parsed.data?.useGemini)
    );
    res.json({ recommendations });
  } catch (error) {
    console.error('Generate recommendations failed:', error);
    res.status(500).json({ error: 'Failed to generate recommendations.' });
  }
});

const updateRecStatusSchema = z.object({
  status: z.enum(['active', 'completed', 'dismissed']),
});

router.patch('/learning-twin/recommendations/:id', async (req: AuthRequest, res: Response) => {
  const id = parsePositiveInt(req.params.id);
  if (!id) {
    res.status(400).json({ error: 'Invalid recommendation ID.' });
    return;
  }
  const parsed = updateRecStatusSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Invalid recommendation status.' });
    return;
  }

  try {
    const updated = await updateRecommendationStatusForUser(req.user!.id, id, parsed.data.status);
    if (!updated) {
      res.status(404).json({ error: 'Recommendation not found.' });
      return;
    }
    res.json({ recommendation: updated });
  } catch (error) {
    console.error('Update recommendation failed:', error);
    res.status(500).json({ error: 'Failed to update recommendation.' });
  }
});

const coachAskSchema = z.object({
  message: z.string().trim().min(2).max(2000),
  conversationId: z.number().int().positive().optional(),
});

router.post('/learning-twin/coach', async (req: AuthRequest, res: Response) => {
  const parsed = coachAskSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Please enter a valid coaching question.', details: parsed.error.flatten() });
    return;
  }

  try {
    const response = await askLearningCoachForUser(req.user!.id, parsed.data);
    res.json(response);
  } catch (error) {
    console.error('Learning Twin coach failed:', error);
    res.status(500).json({ error: 'Failed to generate coaching response.' });
  }
});

router.get('/learning-twin/coach/history', async (req: AuthRequest, res: Response) => {
  const convId =
    typeof req.query.conversationId === 'string'
      ? parsePositiveInt(req.query.conversationId) ?? undefined
      : undefined;
  try {
    const data = await getCoachHistoryForUser(req.user!.id, convId);
    res.json(data);
  } catch (error) {
    console.error('Load coach history failed:', error);
    res.status(500).json({ error: 'Failed to load Learning Coach conversation history.' });
  }
});

router.get('/learning-twin/revisions', async (req: AuthRequest, res: Response) => {
  const status = typeof req.query.status === 'string' ? req.query.status : undefined;
  try {
    const revisions = await getRevisionSessionsForUser(req.user!.id, status);
    res.json({ revisions });
  } catch (error) {
    console.error('Load revisions failed:', error);
    res.status(500).json({ error: 'Failed to load spaced revision sessions.' });
  }
});

const scheduleRevisionSchema = z
  .object({
    subjectName: z.string().trim().min(1).max(120).optional(),
    topicName: z.string().trim().min(1).max(160).optional(),
    createTasks: z.boolean().optional().default(true),
  })
  .optional();

router.post('/learning-twin/revisions/schedule', async (req: AuthRequest, res: Response) => {
  const parsed = scheduleRevisionSchema.safeParse(req.body ?? {});
  if (!parsed.success) {
    res.status(400).json({ error: 'Invalid revision scheduling request.' });
    return;
  }

  try {
    const result = await scheduleSpacedRevisionsForUser(req.user!.id, parsed.data ?? {});
    res.status(201).json(result);
  } catch (error) {
    console.error('Schedule revisions failed:', error);
    res.status(500).json({ error: 'Failed to schedule spaced repetition sessions.' });
  }
});

const updateRevisionSchema = z.object({
  status: z.enum(['scheduled', 'completed', 'skipped']),
  postRevisionScore: z.number().min(0).max(100).optional(),
  effectivenessNote: z.string().trim().max(500).optional(),
});

router.patch('/learning-twin/revisions/:revisionId', async (req: AuthRequest, res: Response) => {
  const revisionId = parsePositiveInt(req.params.revisionId);
  if (!revisionId) {
    res.status(400).json({ error: 'Invalid revision session ID.' });
    return;
  }
  const parsed = updateRevisionSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Invalid revision update payload.', details: parsed.error.flatten() });
    return;
  }

  try {
    const updated = await updateRevisionSessionForUser(req.user!.id, revisionId, parsed.data);
    if (!updated) {
      res.status(404).json({ error: 'Revision session not found.' });
      return;
    }
    res.json({ revision: updated });
  } catch (error) {
    console.error('Update revision failed:', error);
    res.status(500).json({ error: 'Failed to update revision session.' });
  }
});

router.get('/learning-twin/insights', async (req: AuthRequest, res: Response) => {
  const { limit, offset } = parsePagination(req.query as Record<string, unknown>);
  try {
    const insights = await getInsightsForUser(req.user!.id, limit, offset);
    res.json({ insights, limit, offset });
  } catch (error) {
    console.error('Load insights failed:', error);
    res.status(500).json({ error: 'Failed to load learning insights.' });
  }
});

const readInsightSchema = z.object({
  isRead: z.boolean().default(true),
});

router.patch('/learning-twin/insights/:id/read', async (req: AuthRequest, res: Response) => {
  const id = parsePositiveInt(req.params.id);
  if (!id) {
    res.status(400).json({ error: 'Invalid insight ID.' });
    return;
  }
  const parsed = readInsightSchema.safeParse(req.body ?? {});
  if (!parsed.success) {
    res.status(400).json({ error: 'Invalid read state payload.' });
    return;
  }

  try {
    const updated = await markInsightReadForUser(req.user!.id, id, parsed.data.isRead);
    if (!updated) {
      res.status(404).json({ error: 'Learning insight not found.' });
      return;
    }
    res.json({ insight: updated });
  } catch (error) {
    console.error('Mark insight read failed:', error);
    res.status(500).json({ error: 'Failed to update insight status.' });
  }
});

router.get('/learning-twin/weekly-report', async (req: AuthRequest, res: Response) => {
  const { limit } = parsePagination(req.query as Record<string, unknown>);
  try {
    const reports = await getWeeklyReportsForUser(req.user!.id, limit);
    res.json({ reports, latestReport: reports[0] ?? null });
  } catch (error) {
    console.error('Load weekly reports failed:', error);
    res.status(500).json({ error: 'Failed to load weekly learning reports.' });
  }
});

router.post('/learning-twin/weekly-report/generate', async (req: AuthRequest, res: Response) => {
  try {
    const result = await generateWeeklyReportForUser(req.user!.id);
    res.status(result.insufficientData ? 200 : 201).json(result);
  } catch (error) {
    console.error('Generate weekly report failed:', error);
    res.status(500).json({ error: 'Failed to generate weekly learning report.' });
  }
});

router.get('/learning-twin/history', async (req: AuthRequest, res: Response) => {
  const { limit, offset } = parsePagination(req.query as Record<string, unknown>);
  try {
    const history = await getAnalysisHistoryForUser(req.user!.id, limit, offset);
    res.json({ history, limit, offset });
  } catch (error) {
    console.error('Load analysis history failed:', error);
    res.status(500).json({ error: 'Failed to load learning analysis history.' });
  }
});

export default router;
