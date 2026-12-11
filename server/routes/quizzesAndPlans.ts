import { Router } from 'express';
import type { Response } from 'express';
import { Type } from '@google/genai';
import { and, desc, eq } from 'drizzle-orm';
import { z } from 'zod';
import type { AuthRequest } from '../middleware/auth.ts';
import { db } from '../../src/db/index.ts';
import {
  activityLogs,
  quizAttempts,
  quizQuestions,
  quizResponses,
  quizzes,
  studyPlans,
  studySessions,
  subjects,
} from '../../src/db/schema.ts';
import { computeAdaptiveAnalysis } from '../algorithms/adaptiveEngine.ts';
import {
  formatGeminiError,
  generateStructuredContent,
  parseGeminiJson,
} from '../services/geminiClient.ts';
import { dispatchAutomationEvent } from '../services/automationEngine.ts';
import { awardActivityPoints } from '../services/gamificationService.ts';

const router = Router();

// --- Quizzes ---
router.get('/ai/quiz', async (req: AuthRequest, res: Response) => {
  try {
    const quizRows = await db
      .select()
      .from(quizzes)
      .where(eq(quizzes.userId, req.user!.id))
      .orderBy(desc(quizzes.createdAt))
      .limit(30);

    const output = [];
    for (const q of quizRows) {
      const [questions, attempts] = await Promise.all([
        db
          .select()
          .from(quizQuestions)
          .where(eq(quizQuestions.quizId, q.id))
          .orderBy(quizQuestions.questionIndex),
        db
          .select()
          .from(quizAttempts)
          .where(and(eq(quizAttempts.quizId, q.id), eq(quizAttempts.userId, req.user!.id)))
          .orderBy(desc(quizAttempts.id))
          .limit(1),
      ]);

      const latestAttempt = attempts[0] ?? null;
      const responses = latestAttempt
        ? await db
            .select()
            .from(quizResponses)
            .where(eq(quizResponses.attemptId, latestAttempt.id))
        : [];

      output.push({
        ...q,
        questions,
        latestAttempt,
        responses,
      });
    }

    res.json({ quizzes: output });
  } catch (error) {
    console.error('List quizzes failed:', error);
    res.status(500).json({ error: 'Failed to load quizzes.' });
  }
});

const generateQuizSchema = z.object({
  subjectId: z.number().int().positive().nullable().optional(),
  subjectName: z.string().trim().min(1).max(100),
  topic: z.string().trim().min(2).max(160),
  difficulty: z.enum(['easy', 'medium', 'hard']).default('medium'),
  questionCount: z.number().int().min(3).max(15).default(5),
  timeLimitMinutes: z.number().int().min(2).max(60).optional().default(10),
});

router.post('/ai/quiz/generate', async (req: AuthRequest, res: Response) => {
  const parsed = generateQuizSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Invalid quiz parameters.' });
    return;
  }

  const { subjectId, subjectName, topic, difficulty, questionCount, timeLimitMinutes } = parsed.data;

  try {
    const response = await generateStructuredContent({
      contents: `Generate ${questionCount} rigorous, unambiguous 4-option multiple-choice questions on "${topic}" for B.Tech CSE subject "${subjectName}" at "${difficulty}" difficulty.`,
      systemInstruction:
        'You are a university engineering exam question setter. Ensure exactly 4 options per question, correctIndex 0..3, and a concise explanation.',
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
      .slice(0, 15);

    if (validQuestions.length === 0) {
      res.status(502).json({ error: 'Gemini did not return valid MCQs. Please retry.' });
      return;
    }

    const [quizRow] = await db
      .insert(quizzes)
      .values({
        userId: req.user!.id,
        subjectId: subjectId ?? null,
        subjectName,
        topic,
        difficulty,
        totalQuestions: validQuestions.length,
        timeLimitMinutes,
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

    const [attemptRow] = await db
      .insert(quizAttempts)
      .values({
        quizId: quizRow.id,
        userId: req.user!.id,
        score: 0,
        totalQuestions: insertedQuestions.length,
        percentage: 0,
        timeTakenSeconds: 0,
        status: 'in_progress',
      })
      .returning();

    res.status(201).json({
      quiz: {
        ...quizRow,
        questions: insertedQuestions,
        latestAttempt: attemptRow,
        responses: [],
      },
    });
  } catch (err) {
    const formatted = formatGeminiError(err);
    res.status(formatted.status).json({ error: formatted.message });
  }
});

const submitQuizSchema = z.object({
  answers: z.array(
    z.object({
      questionId: z.number().int().positive(),
      selectedIndex: z.number().int().min(-1).max(3),
    })
  ),
  timeTakenSeconds: z.number().int().min(0).max(7200).optional().default(0),
});

router.post('/ai/quiz/:attemptId/submit', async (req: AuthRequest, res: Response) => {
  const attemptId = Number(req.params.attemptId);
  const parsed = submitQuizSchema.safeParse(req.body);
  if (!Number.isInteger(attemptId) || attemptId <= 0 || !parsed.success) {
    res.status(400).json({ error: 'Invalid quiz submission payload.' });
    return;
  }

  try {
    const [attempt] = await db
      .select()
      .from(quizAttempts)
      .where(and(eq(quizAttempts.id, attemptId), eq(quizAttempts.userId, req.user!.id)));

    if (!attempt) {
      res.status(404).json({ error: 'Quiz attempt not found.' });
      return;
    }

    if (attempt.status === 'completed') {
      res.status(400).json({ error: 'Quiz attempt already submitted.' });
      return;
    }

    const questions = await db
      .select()
      .from(quizQuestions)
      .where(eq(quizQuestions.quizId, attempt.quizId));

    const answerMap = new Map(parsed.data.answers.map((a) => [a.questionId, a.selectedIndex]));
    let score = 0;

    const responseValues = questions.map((q) => {
      const selected = answerMap.get(q.id) ?? -1;
      const isCorrect = selected === q.correctIndex;
      if (isCorrect) score += 1;
      return {
        attemptId: attempt.id,
        questionId: q.id,
        selectedIndex: selected,
        isCorrect,
      };
    });

    await db.insert(quizResponses).values(responseValues);

    const percentage =
      questions.length > 0 ? Math.round((score / questions.length) * 100) : 0;

    const [updatedAttempt] = await db
      .update(quizAttempts)
      .set({
        score,
        percentage,
        timeTakenSeconds: parsed.data.timeTakenSeconds,
        status: 'completed',
        completedAt: new Date(),
      })
      .where(eq(quizAttempts.id, attempt.id))
      .returning();

    const [quizRow] = await db.select().from(quizzes).where(eq(quizzes.id, attempt.quizId));

    await db.insert(activityLogs).values({
      userId: req.user!.id,
      actionType: 'quiz_completed',
      entityType: 'quiz_attempt',
      entityId: attempt.id,
      summary: `Completed "${quizRow?.topic ?? 'Quiz'}" (${score}/${questions.length} · ${percentage}%)`,
    });

    // Event-driven workflow automation hook (non-blocking)
    const eventPayload = {
      quizId: attempt.quizId,
      attemptId: attempt.id,
      subjectId: quizRow?.subjectId ?? null,
      subjectName: quizRow?.subjectName ?? 'General',
      topic: quizRow?.topic ?? 'Quiz Topic',
      percentage,
    };
    void dispatchAutomationEvent(req.user!.id, 'quiz_submitted', eventPayload)
      .then(async () => {
        if (percentage < 60) {
          await dispatchAutomationEvent(req.user!.id, 'low_score_streak', {
            ...eventPayload,
            eventRef: `streak_attempt_${attempt.id}`,
          });
        }
      })
      .catch((err) => console.error('Quiz automation trigger failed:', err));

    const pointsAward = await awardActivityPoints({
      userId: req.user!.id,
      points: percentage >= 80 ? 50 : 30,
      eventType: 'quiz_completed',
      referenceKey: `quiz_attempt_${attempt.id}`,
      description: `Completed quiz "${quizRow?.topic ?? 'Assessment'}" (${percentage}%)`,
    });

    res.json({ attempt: updatedAttempt, responses: responseValues, pointsAward });
  } catch (error) {
    console.error('Submit quiz failed:', error);
    res.status(500).json({ error: 'Failed to submit quiz.' });
  }
});

router.delete('/ai/quiz/:quizId', async (req: AuthRequest, res: Response) => {
  const quizId = Number(req.params.quizId);
  if (!Number.isInteger(quizId) || quizId <= 0) {
    res.status(400).json({ error: 'Invalid quiz ID.' });
    return;
  }
  try {
    await db
      .delete(quizzes)
      .where(and(eq(quizzes.id, quizId), eq(quizzes.userId, req.user!.id)));
    res.json({ ok: true });
  } catch (error) {
    console.error('Delete quiz failed:', error);
    res.status(500).json({ error: 'Failed to delete quiz.' });
  }
});

// --- Study Plans ---
router.get('/study-plans', async (req: AuthRequest, res: Response) => {
  try {
    const plans = await db
      .select()
      .from(studyPlans)
      .where(eq(studyPlans.userId, req.user!.id))
      .orderBy(desc(studyPlans.createdAt))
      .limit(20);

    const output = [];
    for (const p of plans) {
      const sessions = await db
        .select()
        .from(studySessions)
        .where(eq(studySessions.studyPlanId, p.id))
        .orderBy(studySessions.sessionDate, studySessions.priorityRank);
      output.push({ ...p, sessions });
    }

    res.json({ studyPlans: output });
  } catch (error) {
    console.error('List study plans failed:', error);
    res.status(500).json({ error: 'Failed to load study plans.' });
  }
});

const generatePlanSchema = z.object({
  title: z.string().trim().min(1).max(160),
  dailyHours: z.number().min(1).max(16),
  daysCount: z.number().int().min(3).max(14).default(7),
  focusNotes: z.string().trim().max(400).optional().default(''),
  subjectsInput: z
    .array(
      z.object({
        subjectName: z.string().trim().min(1).max(100),
        examDate: z.string().trim().max(20),
        difficulty: z.enum(['easy', 'medium', 'hard']).default('medium'),
        pendingTopics: z.string().trim().max(300).optional().default(''),
      })
    )
    .min(1)
    .max(12),
});

router.post('/study-plans/generate', async (req: AuthRequest, res: Response) => {
  const parsed = generatePlanSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Invalid study plan parameters.' });
    return;
  }

  const { title, dailyHours, daysCount, focusNotes, subjectsInput } = parsed.data;
  const userId = req.user!.id;

  try {
    // Incorporate Adaptive Learning Engine weak-area rankings into prompt
    const adaptive = await computeAdaptiveAnalysis(userId);
    const weakSummary = adaptive.subjectRankings
      .slice(0, 3)
      .map((s) => `${s.subjectName}: Priority ${s.priorityScore} (${s.tier}, Avg Quiz ${s.avgQuizScore}%)`)
      .join('; ');

    const todayIso = new Date().toISOString().slice(0, 10);
    const prompt = [
      `Generate a personalized ${daysCount}-day adaptive study timetable starting ${todayIso}.`,
      `Plan Title: ${title}`,
      `Available Daily Hours: ${dailyHours}h/day`,
      `Adaptive Weak-Subject Analysis: ${weakSummary || 'No prior quiz attempts yet.'}`,
      focusNotes ? `Student Notes: ${focusNotes}` : '',
      'Subjects & Exam Schedule:',
      ...subjectsInput.map(
        (s, i) =>
          `${i + 1}. ${s.subjectName} | Exam: ${s.examDate || 'TBD'} | Difficulty: ${s.difficulty}${
            s.pendingTopics ? ` | Pending Topics: ${s.pendingTopics}` : ''
          }`
      ),
      'Include break suggestions (e.g., Pomodoro 50/10), priorityRank (1 = highest), sessionType ("Weak-Area Revision" | "Concept Review" | "Practice Problems" | "Mock Revision"), and durationHours.',
      'Keep total sessions between 6 and 25.',
    ]
      .filter(Boolean)
      .join('\n');

    const aiRes = await generateStructuredContent({
      contents: prompt,
      systemInstruction:
        'You are an adaptive academic planner for B.Tech CSE students. Output valid JSON matching the schema.',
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

    const sessionsList = (parsedPlan.sessions ?? []).slice(0, 40);
    if (sessionsList.length === 0) {
      res.status(502).json({ error: 'Failed to generate valid study sessions.' });
      return;
    }

    const allSubjects = await db.select().from(subjects);
    const subjectIdByName = new Map(
      allSubjects.map((s) => [s.name.toLowerCase(), s.id])
    );

    const [planRow] = await db
      .insert(studyPlans)
      .values({
        userId,
        title,
        dailyHours,
        daysCount,
        focusNotes: focusNotes || `Adaptive priority: ${weakSummary}`,
      })
      .returning();

    const insertedSessions = await db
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

    res.status(201).json({
      studyPlan: { ...planRow, sessions: insertedSessions },
    });
  } catch (err) {
    const formatted = formatGeminiError(err);
    res.status(formatted.status).json({ error: formatted.message });
  }
});

const updateSessionSchema = z.object({
  completed: z.boolean().optional(),
  actualHours: z.number().min(0).max(16).optional(),
  topic: z.string().trim().min(1).max(200).optional(),
  durationHours: z.number().min(0.25).max(8).optional(),
  notes: z.string().trim().max(400).optional(),
});

router.patch('/study-plans/sessions/:sessionId', async (req: AuthRequest, res: Response) => {
  const sessionId = Number(req.params.sessionId);
  const parsed = updateSessionSchema.safeParse(req.body);
  if (!Number.isInteger(sessionId) || sessionId <= 0 || !parsed.success) {
    res.status(400).json({ error: 'Invalid session update request.' });
    return;
  }

  try {
    const [sessionRow] = await db
      .select({
        session: studySessions,
        planUserId: studyPlans.userId,
      })
      .from(studySessions)
      .innerJoin(studyPlans, eq(studySessions.studyPlanId, studyPlans.id))
      .where(eq(studySessions.id, sessionId));

    if (!sessionRow || sessionRow.planUserId !== req.user!.id) {
      res.status(404).json({ error: 'Study session not found or access denied.' });
      return;
    }

    const patchData: Record<string, unknown> = {};
    if (parsed.data.completed !== undefined) patchData.completed = parsed.data.completed;
    if (parsed.data.actualHours !== undefined) patchData.actualHours = parsed.data.actualHours;
    if (parsed.data.topic !== undefined) patchData.topic = parsed.data.topic;
    if (parsed.data.durationHours !== undefined) patchData.durationHours = parsed.data.durationHours;
    if (parsed.data.notes !== undefined) patchData.notes = parsed.data.notes;

    const [updated] = await db
      .update(studySessions)
      .set(patchData)
      .where(eq(studySessions.id, sessionId))
      .returning();

    if (parsed.data.completed === true) {
      const hours = parsed.data.actualHours ?? updated.durationHours;
      await db.insert(activityLogs).values({
        userId: req.user!.id,
        actionType: 'study_session',
        entityType: 'study_session',
        entityId: updated.id,
        summary: `Completed study session: ${updated.subjectName} — ${updated.topic}`,
        hoursLogged: hours,
      });

      await awardActivityPoints({
        userId: req.user!.id,
        points: 20,
        eventType: 'study_session',
        referenceKey: `study_session_${updated.id}`,
        description: `Completed study session: ${updated.subjectName} — ${updated.topic}`,
      });
    }

    res.json({ session: updated });
  } catch (error) {
    console.error('Update session failed:', error);
    res.status(500).json({ error: 'Failed to update study session.' });
  }
});

const addSessionSchema = z.object({
  subjectName: z.string().trim().min(1).max(100),
  dayLabel: z.string().trim().min(1).max(30),
  sessionDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  topic: z.string().trim().min(1).max(200),
  durationHours: z.number().min(0.5).max(8),
  notes: z.string().trim().max(400).optional().default(''),
});

router.post('/study-plans/:planId/sessions', async (req: AuthRequest, res: Response) => {
  const planId = Number(req.params.planId);
  const parsed = addSessionSchema.safeParse(req.body);
  if (!Number.isInteger(planId) || planId <= 0 || !parsed.success) {
    res.status(400).json({ error: 'Invalid session payload.' });
    return;
  }

  try {
    const [plan] = await db
      .select()
      .from(studyPlans)
      .where(and(eq(studyPlans.id, planId), eq(studyPlans.userId, req.user!.id)));
    if (!plan) {
      res.status(404).json({ error: 'Study plan not found.' });
      return;
    }

    const [created] = await db
      .insert(studySessions)
      .values({
        studyPlanId: planId,
        subjectName: parsed.data.subjectName,
        dayLabel: parsed.data.dayLabel,
        sessionDate: parsed.data.sessionDate,
        topic: parsed.data.topic,
        durationHours: parsed.data.durationHours,
        sessionType: 'Custom Session',
        breakSuggestion: '10-min break after 50 mins',
        priorityRank: 2,
        notes: parsed.data.notes,
      })
      .returning();

    res.status(201).json({ session: created });
  } catch (error) {
    console.error('Add study session failed:', error);
    res.status(500).json({ error: 'Failed to add study session.' });
  }
});

router.delete('/study-plans/:planId', async (req: AuthRequest, res: Response) => {
  const planId = Number(req.params.planId);
  if (!Number.isInteger(planId) || planId <= 0) {
    res.status(400).json({ error: 'Invalid study plan ID.' });
    return;
  }
  try {
    await db
      .delete(studyPlans)
      .where(and(eq(studyPlans.id, planId), eq(studyPlans.userId, req.user!.id)));
    res.json({ ok: true });
  } catch (error) {
    console.error('Delete study plan failed:', error);
    res.status(500).json({ error: 'Failed to delete study plan.' });
  }
});

export default router;
