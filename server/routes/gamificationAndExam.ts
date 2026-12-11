import { Router } from 'express';
import type { Response } from 'express';
import { Type } from '@google/genai';
import { and, desc, eq } from 'drizzle-orm';
import { z } from 'zod';
import type { AuthRequest } from '../middleware/auth.ts';
import { db } from '../../src/db/index.ts';
import {
  activityLogs,
  documents,
  examSyllabi,
  examTopics,
  mockTestAttempts,
  mockTests,
  quizAttempts,
  quizzes,
  studentStreaks,
} from '../../src/db/schema.ts';
import { dispatchAutomationEvent } from '../services/automationEngine.ts';
import {
  awardActivityPoints,
  getGamificationOverviewForUser,
} from '../services/gamificationService.ts';
import {
  formatGeminiError,
  generateStructuredContent,
  parseGeminiJson,
} from '../services/geminiClient.ts';

const router = Router();

// =======================================
// MODULE 5: GAMIFICATION & ENGAGEMENT
// =======================================
router.get('/gamification/overview', async (req: AuthRequest, res: Response) => {
  try {
    const overview = await getGamificationOverviewForUser(req.user!.id);
    res.json(overview);
  } catch (error) {
    console.error('Gamification overview failed:', error);
    res.status(500).json({ error: 'Failed to load gamification overview.' });
  }
});

const weeklyGoalSchema = z.object({
  weeklyGoalPoints: z.number().int().min(50).max(2000),
});

router.patch('/gamification/weekly-goal', async (req: AuthRequest, res: Response) => {
  const parsed = weeklyGoalSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Weekly goal must be between 50 and 2000 points.' });
    return;
  }

  try {
    await getGamificationOverviewForUser(req.user!.id);
    const [updated] = await db
      .update(studentStreaks)
      .set({ weeklyGoalPoints: parsed.data.weeklyGoalPoints, updatedAt: new Date() })
      .where(eq(studentStreaks.userId, req.user!.id))
      .returning();
    res.json({ streak: updated });
  } catch (error) {
    console.error('Update weekly goal failed:', error);
    res.status(500).json({ error: 'Failed to update weekly goal.' });
  }
});

// =======================================
// MODULE 6: AI EXAM PREPARATION MODE
// =======================================
export function computeExplainableReadinessScore(params: {
  completedTopics: number;
  totalTopics: number;
  importantCompleted: number;
  importantTotal: number;
  avgAssessmentPct: number | null;
}): {
  readinessScore: number;
  summary: string;
} {
  const topicPct =
    params.totalTopics > 0 ? (params.completedTopics / params.totalTopics) * 100 : 0;
  const impPct =
    params.importantTotal > 0 ? (params.importantCompleted / params.importantTotal) * 100 : topicPct;
  const assessPct = params.avgAssessmentPct ?? 0;

  const score = Number((0.45 * topicPct + 0.35 * assessPct + 0.2 * impPct).toFixed(1));
  const summary = `Syllabus: ${Math.round(topicPct)}% (${params.completedTopics}/${params.totalTopics} topics) · High-priority topics: ${Math.round(impPct)}% · Quiz/Mock average: ${Math.round(assessPct)}% (explainable readiness indicator, not an exam outcome guarantee).`;
  return { readinessScore: score, summary };
}

async function recomputeSyllabusReadiness(userId: number, syllabusId: number) {
  const [syllabus] = await db
    .select()
    .from(examSyllabi)
    .where(and(eq(examSyllabi.id, syllabusId), eq(examSyllabi.userId, userId)));
  if (!syllabus) return null;

  const [topics, quizRows, attemptRows, mockRows, mockAttemptRows] = await Promise.all([
    db.select().from(examTopics).where(eq(examTopics.syllabusId, syllabusId)),
    db.select().from(quizzes).where(eq(quizzes.userId, userId)),
    db
      .select()
      .from(quizAttempts)
      .where(and(eq(quizAttempts.userId, userId), eq(quizAttempts.status, 'completed'))),
    db
      .select()
      .from(mockTests)
      .where(and(eq(mockTests.userId, userId), eq(mockTests.syllabusId, syllabusId))),
    db.select().from(mockTestAttempts).where(eq(mockTestAttempts.userId, userId)),
  ]);

  const matchingQuizIds = new Set(
    quizRows
      .filter(
        (q) =>
          (syllabus.subjectId && q.subjectId === syllabus.subjectId) ||
          q.subjectName.toLowerCase() === syllabus.subjectName.toLowerCase()
      )
      .map((q) => q.id)
  );
  const matchingQuizPcts = attemptRows
    .filter((a) => matchingQuizIds.has(a.quizId))
    .map((a) => a.percentage);

  const matchingMockIds = new Set(mockRows.map((m) => m.id));
  const matchingMockPcts = mockAttemptRows
    .filter((a) => matchingMockIds.has(a.mockTestId))
    .map((a) => a.percentage);

  const allScores = [...matchingQuizPcts, ...matchingMockPcts];
  const avgAssessmentPct =
    allScores.length > 0
      ? allScores.reduce((a, b) => a + b, 0) / allScores.length
      : null;

  const importantTopics = topics.filter((t) => t.isImportant);
  const { readinessScore, summary } = computeExplainableReadinessScore({
    completedTopics: topics.filter((t) => t.completed).length,
    totalTopics: topics.length,
    importantCompleted: importantTopics.filter((t) => t.completed).length,
    importantTotal: importantTopics.length,
    avgAssessmentPct,
  });

  const [updated] = await db
    .update(examSyllabi)
    .set({ readinessScore, readinessSummary: summary, updatedAt: new Date() })
    .where(eq(examSyllabi.id, syllabusId))
    .returning();

  return updated;
}

router.get('/exam-prep/overview', async (req: AuthRequest, res: Response) => {
  const userId = req.user!.id;
  try {
    const [syllabiRows, topicsRows, testRows, attemptRows] = await Promise.all([
      db
        .select()
        .from(examSyllabi)
        .where(eq(examSyllabi.userId, userId))
        .orderBy(desc(examSyllabi.createdAt)),
      db
        .select()
        .from(examTopics)
        .where(eq(examTopics.userId, userId))
        .orderBy(examTopics.id),
      db
        .select()
        .from(mockTests)
        .where(eq(mockTests.userId, userId))
        .orderBy(desc(mockTests.createdAt))
        .limit(20),
      db
        .select()
        .from(mockTestAttempts)
        .where(eq(mockTestAttempts.userId, userId))
        .orderBy(desc(mockTestAttempts.completedAt))
        .limit(30),
    ]);

    const syllabi = syllabiRows.map((s) => ({
      ...s,
      topics: topicsRows.filter((t) => t.syllabusId === s.id),
    }));

    res.json({ syllabi, mockTests: testRows, attempts: attemptRows });
  } catch (error) {
    console.error('Exam prep overview failed:', error);
    res.status(500).json({ error: 'Failed to load exam preparation overview.' });
  }
});

const createSyllabusSchema = z.object({
  subjectId: z.number().int().positive().nullable().optional(),
  subjectName: z.string().trim().min(2).max(120),
  examDate: z.string().regex(/^(\d{4}-\d{2}-\d{2})?$/).optional().default(''),
  targetScore: z.number().int().min(40).max(100).default(80),
  topicsRaw: z.string().trim().min(2).max(6000),
});

router.post('/exam-prep/syllabi', async (req: AuthRequest, res: Response) => {
  const parsed = createSyllabusSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Invalid syllabus input.' });
    return;
  }

  const { subjectId, subjectName, examDate, targetScore, topicsRaw } = parsed.data;
  const userId = req.user!.id;

  try {
    // Parse comma/newline topics cleanly, or extract units with Gemini if paragraph text
    const rawLines = topicsRaw
      .split(/[\n,;]+/)
      .map((s) => s.trim())
      .filter((s) => s.length >= 2);

    let structuredTopics: Array<{
      unitName: string;
      topicName: string;
      weightage: 'low' | 'medium' | 'high';
      isImportant: boolean;
    }> = [];

    if (rawLines.length >= 2 && rawLines.length <= 25 && rawLines.every((l) => l.length <= 90)) {
      structuredTopics = rawLines.map((t, idx) => ({
        unitName: `Unit ${Math.floor(idx / 3) + 1}`,
        topicName: t,
        weightage: idx < 2 ? 'high' : 'medium',
        isImportant: idx < 2,
      }));
    } else {
      const aiRes = await generateStructuredContent({
        contents: `Parse the following syllabus text for "${subjectName}" into concise structured exam topics (unitName, topicName, weightage low|medium|high, isImportant boolean).\n\n${topicsRaw}`,
        systemInstruction:
          'You are a university exam syllabus organizer. Return 4 to 15 clean topics in valid JSON.',
        responseSchema: {
          type: Type.OBJECT,
          properties: {
            topics: {
              type: Type.ARRAY,
              items: {
                type: Type.OBJECT,
                properties: {
                  unitName: { type: Type.STRING },
                  topicName: { type: Type.STRING },
                  weightage: { type: Type.STRING },
                  isImportant: { type: Type.BOOLEAN },
                },
                required: ['unitName', 'topicName', 'weightage', 'isImportant'],
              },
            },
          },
          required: ['topics'],
        },
      });
      const aiJson = parseGeminiJson<{
        topics?: Array<{
          unitName: string;
          topicName: string;
          weightage: string;
          isImportant: boolean;
        }>;
      }>(aiRes.text);
      structuredTopics = (aiJson.topics ?? []).slice(0, 20).map((t) => ({
        unitName: (t.unitName || 'Unit 1').slice(0, 40),
        topicName: (t.topicName || 'Core Topic').slice(0, 140),
        weightage:
          t.weightage === 'high' || t.weightage === 'low' ? t.weightage : 'medium',
        isImportant: Boolean(t.isImportant),
      }));
    }

    if (structuredTopics.length === 0) {
      res.status(400).json({ error: 'Could not extract any valid topics from syllabus.' });
      return;
    }

    const [createdSyllabus] = await db
      .insert(examSyllabi)
      .values({
        userId,
        subjectId: subjectId ?? null,
        subjectName,
        examDate,
        targetScore,
        readinessScore: 0,
        readinessSummary: 'Syllabus created. Complete topics and mock tests to update readiness.',
      })
      .returning();

    const insertedTopics = await db
      .insert(examTopics)
      .values(
        structuredTopics.map((t) => ({
          syllabusId: createdSyllabus.id,
          userId,
          unitName: t.unitName,
          topicName: t.topicName,
          weightage: t.weightage,
          isImportant: t.isImportant,
          completed: false,
        }))
      )
      .returning();

    const updatedSyllabus = await recomputeSyllabusReadiness(userId, createdSyllabus.id);

    if (examDate) {
      void dispatchAutomationEvent(userId, 'schedule_change', {
        subjectId: subjectId ?? null,
        subjectName,
        triggerReason: `Exam syllabus registered for ${subjectName} (exam ${examDate})`,
      }).catch((err) => console.error('Exam syllabus schedule trigger failed:', err));
    }

    res.status(201).json({
      syllabus: { ...(updatedSyllabus ?? createdSyllabus), topics: insertedTopics },
    });
  } catch (err) {
    const formatted = formatGeminiError(err);
    res.status(formatted.status).json({ error: formatted.message });
  }
});

const patchTopicSchema = z.object({
  completed: z.boolean().optional(),
  isImportant: z.boolean().optional(),
  weightage: z.enum(['low', 'medium', 'high']).optional(),
});

router.patch('/exam-prep/topics/:id', async (req: AuthRequest, res: Response) => {
  const id = Number(req.params.id);
  const parsed = patchTopicSchema.safeParse(req.body);
  if (!Number.isInteger(id) || id <= 0 || !parsed.success) {
    res.status(400).json({ error: 'Invalid topic update request.' });
    return;
  }

  const userId = req.user!.id;
  try {
    const [existing] = await db
      .select()
      .from(examTopics)
      .where(and(eq(examTopics.id, id), eq(examTopics.userId, userId)));
    if (!existing) {
      res.status(404).json({ error: 'Exam topic not found.' });
      return;
    }

    const [updated] = await db
      .update(examTopics)
      .set({ ...parsed.data, updatedAt: new Date() })
      .where(eq(examTopics.id, id))
      .returning();

    if (parsed.data.completed === true && !existing.completed) {
      await awardActivityPoints({
        userId,
        points: 10,
        eventType: 'exam_topic_completed',
        referenceKey: `exam_topic_${id}`,
        description: `Completed exam syllabus topic: ${updated.topicName}`,
      });
    }

    const syllabus = await recomputeSyllabusReadiness(userId, existing.syllabusId);
    res.json({ topic: updated, syllabus });
  } catch (error) {
    console.error('Update exam topic failed:', error);
    res.status(500).json({ error: 'Failed to update exam topic.' });
  }
});

router.post('/exam-prep/syllabi/:id/ai-plan', async (req: AuthRequest, res: Response) => {
  const id = Number(req.params.id);
  const userId = req.user!.id;
  if (!Number.isInteger(id) || id <= 0) {
    res.status(400).json({ error: 'Invalid syllabus ID.' });
    return;
  }

  try {
    const [syllabus] = await db
      .select()
      .from(examSyllabi)
      .where(and(eq(examSyllabi.id, id), eq(examSyllabi.userId, userId)));
    if (!syllabus) {
      res.status(404).json({ error: 'Exam syllabus not found.' });
      return;
    }

    const [topics, userDocs] = await Promise.all([
      db.select().from(examTopics).where(eq(examTopics.syllabusId, id)),
      db
        .select({ title: documents.title, rawText: documents.rawText })
        .from(documents)
        .where(eq(documents.userId, userId))
        .orderBy(desc(documents.createdAt))
        .limit(3),
    ]);

    const docExcerpt = userDocs
      .map((d) => `[${d.title}]: ${d.rawText.slice(0, 2000)}`)
      .join('\n\n');

    const aiRes = await generateStructuredContent({
      contents: [
        `Subject: ${syllabus.subjectName} | Exam Date: ${syllabus.examDate || 'Upcoming'} | Target: ${syllabus.targetScore}%`,
        `Topics:\n${topics
          .map(
            (t) =>
              `- ${t.unitName}: ${t.topicName} (${t.weightage}, ${t.completed ? 'completed' : 'pending'})`
          )
          .join('\n')}`,
        docExcerpt ? `Uploaded Study Materials Excerpts:\n${docExcerpt}` : '',
        'Identify the top 5-7 high-yield importantTopics from the syllabus and uploaded materials, and create a focused 5-day revisionPlan (day, focusTopics, strategy, hours).',
      ]
        .filter(Boolean)
        .join('\n\n'),
      systemInstruction:
        'You are an engineering exam preparation strategist. Output valid JSON matching the schema.',
      responseSchema: {
        type: Type.OBJECT,
        properties: {
          importantTopics: { type: Type.ARRAY, items: { type: Type.STRING } },
          revisionPlan: {
            type: Type.ARRAY,
            items: {
              type: Type.OBJECT,
              properties: {
                day: { type: Type.STRING },
                focusTopics: { type: Type.ARRAY, items: { type: Type.STRING } },
                strategy: { type: Type.STRING },
                hours: { type: Type.NUMBER },
              },
              required: ['day', 'focusTopics', 'strategy', 'hours'],
            },
          },
        },
        required: ['importantTopics', 'revisionPlan'],
      },
    });

    const aiJson = parseGeminiJson<{
      importantTopics?: string[];
      revisionPlan?: Array<{
        day: string;
        focusTopics: string[];
        strategy: string;
        hours: number;
      }>;
    }>(aiRes.text);

    const [updated] = await db
      .update(examSyllabi)
      .set({
        importantTopicsJson: (aiJson.importantTopics ?? []).slice(0, 10),
        revisionPlanJson: (aiJson.revisionPlan ?? []).slice(0, 7),
        updatedAt: new Date(),
      })
      .where(eq(examSyllabi.id, id))
      .returning();

    res.json({ syllabus: updated });
  } catch (err) {
    const formatted = formatGeminiError(err);
    res.status(formatted.status).json({ error: formatted.message });
  }
});

const generateMockSchema = z.object({
  syllabusId: z.number().int().positive(),
  questionCount: z.number().int().min(4).max(12).default(6),
  durationMinutes: z.number().int().min(5).max(60).default(15),
});

router.post('/exam-prep/mock-tests/generate', async (req: AuthRequest, res: Response) => {
  const parsed = generateMockSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Invalid mock test request.' });
    return;
  }

  const userId = req.user!.id;
  const { syllabusId, questionCount, durationMinutes } = parsed.data;

  try {
    const [syllabus] = await db
      .select()
      .from(examSyllabi)
      .where(and(eq(examSyllabi.id, syllabusId), eq(examSyllabi.userId, userId)));
    if (!syllabus) {
      res.status(404).json({ error: 'Exam syllabus not found.' });
      return;
    }

    const topics = await db
      .select()
      .from(examTopics)
      .where(eq(examTopics.syllabusId, syllabusId));

    const topicNames = topics.map((t) => t.topicName).slice(0, 10);

    const aiRes = await generateStructuredContent({
      contents: `Generate a ${questionCount}-question timed mock examination for B.Tech CSE subject "${syllabus.subjectName}" covering these syllabus topics: ${topicNames.join(', ') || syllabus.subjectName}. Each question must include topic, questionText, 4 options, correctIndex (0..3), and explanation.`,
      systemInstruction:
        'You are a university exam setter. Ensure unambiguous 4-option engineering MCQs in valid JSON.',
      responseSchema: {
        type: Type.OBJECT,
        properties: {
          title: { type: Type.STRING },
          questions: {
            type: Type.ARRAY,
            items: {
              type: Type.OBJECT,
              properties: {
                topic: { type: Type.STRING },
                questionText: { type: Type.STRING },
                options: { type: Type.ARRAY, items: { type: Type.STRING } },
                correctIndex: { type: Type.INTEGER },
                explanation: { type: Type.STRING },
              },
              required: ['topic', 'questionText', 'options', 'correctIndex', 'explanation'],
            },
          },
        },
        required: ['title', 'questions'],
      },
    });

    const aiJson = parseGeminiJson<{
      title?: string;
      questions?: Array<{
        topic: string;
        questionText: string;
        options: string[];
        correctIndex: number;
        explanation: string;
      }>;
    }>(aiRes.text);

    const validQuestions = (aiJson.questions ?? [])
      .filter((q) => Array.isArray(q.options) && q.options.length === 4)
      .slice(0, 15)
      .map((q, idx) => ({
        index: idx,
        topic: String(q.topic || syllabus.subjectName).slice(0, 120),
        questionText: String(q.questionText).slice(0, 500),
        options: q.options.map((o) => String(o).slice(0, 220)),
        correctIndex: Math.min(3, Math.max(0, Math.round(Number(q.correctIndex) || 0))),
        explanation: String(q.explanation).slice(0, 600),
      }));

    if (validQuestions.length === 0) {
      res.status(502).json({ error: 'Gemini did not return valid mock questions. Please retry.' });
      return;
    }

    const [mockTest] = await db
      .insert(mockTests)
      .values({
        userId,
        syllabusId: syllabus.id,
        subjectId: syllabus.subjectId,
        subjectName: syllabus.subjectName,
        title: (aiJson.title || `${syllabus.subjectName} Mock Exam`).slice(0, 160),
        durationMinutes,
        totalQuestions: validQuestions.length,
        questionsJson: validQuestions,
      })
      .returning();

    res.status(201).json({ mockTest });
  } catch (err) {
    const formatted = formatGeminiError(err);
    res.status(formatted.status).json({ error: formatted.message });
  }
});

const submitMockSchema = z.object({
  answers: z.array(
    z.object({
      questionIndex: z.number().int().min(0),
      selectedIndex: z.number().int().min(-1).max(3),
    })
  ),
  timeTakenSeconds: z.number().int().min(0).max(7200),
});

router.post('/exam-prep/mock-tests/:id/submit', async (req: AuthRequest, res: Response) => {
  const id = Number(req.params.id);
  const parsed = submitMockSchema.safeParse(req.body);
  if (!Number.isInteger(id) || id <= 0 || !parsed.success) {
    res.status(400).json({ error: 'Invalid mock test submission.' });
    return;
  }

  const userId = req.user!.id;
  try {
    const [testRow] = await db
      .select()
      .from(mockTests)
      .where(and(eq(mockTests.id, id), eq(mockTests.userId, userId)));
    if (!testRow) {
      res.status(404).json({ error: 'Mock test not found.' });
      return;
    }

    const ansMap = new Map(
      parsed.data.answers.map((a) => [a.questionIndex, a.selectedIndex])
    );

    let score = 0;
    const weakTopicSet = new Set<string>();
    const graded = testRow.questionsJson.map((q) => {
      const selectedIndex = ansMap.get(q.index) ?? -1;
      const isCorrect = selectedIndex === q.correctIndex;
      if (isCorrect) {
        score += 1;
      } else if (q.topic) {
        weakTopicSet.add(q.topic);
      }
      return { questionIndex: q.index, selectedIndex, isCorrect };
    });

    const total = testRow.questionsJson.length;
    const percentage = total > 0 ? Math.round((score / total) * 100) : 0;
    const weakTopics = Array.from(weakTopicSet);

    const [attempt] = await db
      .insert(mockTestAttempts)
      .values({
        mockTestId: testRow.id,
        userId,
        score,
        totalQuestions: total,
        percentage,
        timeTakenSeconds: parsed.data.timeTakenSeconds,
        answersJson: graded,
        weakTopicsJson: weakTopics,
      })
      .returning();

    await db.insert(activityLogs).values({
      userId,
      actionType: 'mock_test_completed',
      entityType: 'mock_test_attempt',
      entityId: attempt.id,
      summary: `Completed Mock Exam "${testRow.title}" (${score}/${total} · ${percentage}%)`,
    });

    await awardActivityPoints({
      userId,
      points: percentage >= 80 ? 55 : 40,
      eventType: 'mock_test_completed',
      referenceKey: `mock_attempt_${attempt.id}`,
      description: `Completed ${testRow.subjectName} mock exam (${percentage}%)`,
    });

    if (testRow.syllabusId) {
      await recomputeSyllabusReadiness(userId, testRow.syllabusId);
    }

    if (percentage < 60 && weakTopics.length > 0) {
      void dispatchAutomationEvent(userId, 'quiz_submitted', {
        subjectId: testRow.subjectId,
        subjectName: testRow.subjectName,
        topic: weakTopics[0],
        percentage,
        eventRef: `mock_attempt_${attempt.id}`,
      }).catch((err) => console.error('Mock exam automation trigger failed:', err));
    }

    res.status(201).json({ attempt });
  } catch (error) {
    console.error('Submit mock test failed:', error);
    res.status(500).json({ error: 'Failed to submit mock test.' });
  }
});

router.delete('/exam-prep/syllabi/:id', async (req: AuthRequest, res: Response) => {
  const id = Number(req.params.id);
  if (!Number.isInteger(id) || id <= 0) {
    res.status(400).json({ error: 'Invalid syllabus ID.' });
    return;
  }
  await db
    .delete(examSyllabi)
    .where(and(eq(examSyllabi.id, id), eq(examSyllabi.userId, req.user!.id)));
  res.json({ ok: true });
});

export default router;
