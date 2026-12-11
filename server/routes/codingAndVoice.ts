import { Router } from 'express';
import type { Response } from 'express';
import { Type } from '@google/genai';
import { and, desc, eq } from 'drizzle-orm';
import { z } from 'zod';
import type { AuthRequest } from '../middleware/auth.ts';
import { db } from '../../src/db/index.ts';
import {
  activityLogs,
  codingQuestions,
  codingSessions,
  voiceInteractionLogs,
} from '../../src/db/schema.ts';
import { awardActivityPoints } from '../services/gamificationService.ts';
import {
  formatGeminiError,
  generateStructuredContent,
  parseGeminiJson,
} from '../services/geminiClient.ts';

const router = Router();

// ==============================
// MODULE 1: AI CODING ASSISTANT
// ==============================
router.get('/coding/overview', async (req: AuthRequest, res: Response) => {
  const userId = req.user!.id;
  try {
    const [sessions, questions] = await Promise.all([
      db
        .select()
        .from(codingSessions)
        .where(eq(codingSessions.userId, userId))
        .orderBy(desc(codingSessions.createdAt))
        .limit(30),
      db
        .select()
        .from(codingQuestions)
        .where(eq(codingQuestions.userId, userId))
        .orderBy(desc(codingQuestions.createdAt))
        .limit(30),
    ]);
    res.json({ sessions, questions });
  } catch (error) {
    console.error('Coding overview failed:', error);
    res.status(500).json({ error: 'Failed to load coding assistant history.' });
  }
});

const analyzeCodeSchema = z.object({
  language: z.enum(['c', 'cpp', 'python', 'java', 'javascript']),
  mode: z.enum(['explain', 'debug', 'optimize', 'concept']),
  title: z.string().trim().max(120).optional().default(''),
  codeSnippet: z.string().max(15000).optional().default(''),
  prompt: z.string().trim().max(2000).optional().default(''),
});

router.post('/coding/analyze', async (req: AuthRequest, res: Response) => {
  const parsed = analyzeCodeSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Invalid coding assistant request.' });
    return;
  }

  const { language, mode, title, codeSnippet, prompt } = parsed.data;
  if (!codeSnippet.trim() && !prompt.trim()) {
    res.status(400).json({ error: 'Please provide code or a programming question.' });
    return;
  }

  try {
    // Static AI analysis only — never execute arbitrary user code on the server
    const response = await generateStructuredContent({
      contents: [
        `Language: ${language.toUpperCase()}`,
        `Assistance Mode: ${mode}`,
        prompt ? `Student Question / Context: ${prompt}` : '',
        codeSnippet ? `Source Code:\n\`\`\`${language}\n${codeSnippet}\n\`\`\`` : '',
        'Provide a clear summary, detailed educational explanation, detected bugs/edge-case issues (if any), optimized/corrected reference code, time & space complexity analysis, and step-by-step walkthrough.',
      ]
        .filter(Boolean)
        .join('\n\n'),
      systemInstruction:
        'You are a senior B.Tech Computer Science programming mentor supporting C, C++, Python, Java, and JavaScript. Never invent runtime execution outputs; analyze code statically and pedagogically in valid JSON.',
      responseSchema: {
        type: Type.OBJECT,
        properties: {
          summary: { type: Type.STRING },
          explanation: { type: Type.STRING },
          issues: { type: Type.ARRAY, items: { type: Type.STRING } },
          optimizedCode: { type: Type.STRING },
          complexity: { type: Type.STRING },
          stepByStep: { type: Type.ARRAY, items: { type: Type.STRING } },
        },
        required: [
          'summary',
          'explanation',
          'issues',
          'optimizedCode',
          'complexity',
          'stepByStep',
        ],
      },
    });

    const aiJson = parseGeminiJson<{
      summary?: string;
      explanation?: string;
      issues?: string[];
      optimizedCode?: string;
      complexity?: string;
      stepByStep?: string[];
    }>(response.text);

    const sessionTitle =
      title ||
      (prompt
        ? prompt.slice(0, 70)
        : `${language.toUpperCase()} ${mode} session`);

    const [saved] = await db
      .insert(codingSessions)
      .values({
        userId: req.user!.id,
        language,
        mode,
        title: sessionTitle,
        codeSnippet,
        prompt,
        aiResponseJson: {
          summary: aiJson.summary ?? '',
          explanation: aiJson.explanation ?? '',
          issues: aiJson.issues ?? [],
          optimizedCode: aiJson.optimizedCode ?? '',
          complexity: aiJson.complexity ?? '',
          stepByStep: aiJson.stepByStep ?? [],
        },
      })
      .returning();

    await db.insert(activityLogs).values({
      userId: req.user!.id,
      actionType: 'coding_session',
      entityType: 'coding_session',
      entityId: saved.id,
      summary: `AI Coding (${language.toUpperCase()} · ${mode}): ${sessionTitle}`,
    });

    res.status(201).json({ session: saved });
  } catch (err) {
    const formatted = formatGeminiError(err);
    res.status(formatted.status).json({ error: formatted.message });
  }
});

const practiceGenSchema = z.object({
  language: z.enum(['c', 'cpp', 'python', 'java', 'javascript']),
  topic: z.string().trim().min(2).max(120),
  difficulty: z.enum(['easy', 'medium', 'hard']).default('medium'),
});

router.post('/coding/practice/generate', async (req: AuthRequest, res: Response) => {
  const parsed = practiceGenSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Invalid practice problem request.' });
    return;
  }

  const { language, topic, difficulty } = parsed.data;
  try {
    const response = await generateStructuredContent({
      contents: `Generate a ${difficulty} programming practice problem on "${topic}" tailored for ${language.toUpperCase()} interview & lab preparation, with sample I/O, hint, complete clean ${language.toUpperCase()} solution code, and step-by-step explanation.`,
      systemInstruction:
        'You are a university Data Structures & Algorithms instructor. Return valid JSON matching the schema.',
      responseSchema: {
        type: Type.OBJECT,
        properties: {
          title: { type: Type.STRING },
          problemStatement: { type: Type.STRING },
          constraintsText: { type: Type.STRING },
          sampleInput: { type: Type.STRING },
          sampleOutput: { type: Type.STRING },
          hint: { type: Type.STRING },
          solutionCode: { type: Type.STRING },
          stepByStepExplanation: { type: Type.STRING },
        },
        required: [
          'title',
          'problemStatement',
          'constraintsText',
          'sampleInput',
          'sampleOutput',
          'hint',
          'solutionCode',
          'stepByStepExplanation',
        ],
      },
    });

    const aiJson = parseGeminiJson<{
      title?: string;
      problemStatement?: string;
      constraintsText?: string;
      sampleInput?: string;
      sampleOutput?: string;
      hint?: string;
      solutionCode?: string;
      stepByStepExplanation?: string;
    }>(response.text);

    const [created] = await db
      .insert(codingQuestions)
      .values({
        userId: req.user!.id,
        language,
        topic,
        difficulty,
        title: (aiJson.title || `${topic} Challenge`).slice(0, 160),
        problemStatement: aiJson.problemStatement || 'Solve the problem.',
        constraintsText: aiJson.constraintsText || '',
        sampleInput: aiJson.sampleInput || '',
        sampleOutput: aiJson.sampleOutput || '',
        hint: aiJson.hint || '',
        solutionCode: aiJson.solutionCode || '',
        stepByStepExplanation: aiJson.stepByStepExplanation || '',
        completed: false,
      })
      .returning();

    res.status(201).json({ question: created });
  } catch (err) {
    const formatted = formatGeminiError(err);
    res.status(formatted.status).json({ error: formatted.message });
  }
});

router.patch('/coding/practice/:id/complete', async (req: AuthRequest, res: Response) => {
  const id = Number(req.params.id);
  if (!Number.isInteger(id) || id <= 0) {
    res.status(400).json({ error: 'Invalid practice question ID.' });
    return;
  }

  try {
    const [existing] = await db
      .select()
      .from(codingQuestions)
      .where(and(eq(codingQuestions.id, id), eq(codingQuestions.userId, req.user!.id)));
    if (!existing) {
      res.status(404).json({ error: 'Practice question not found.' });
      return;
    }

    const nextCompleted = !existing.completed;
    const [updated] = await db
      .update(codingQuestions)
      .set({ completed: nextCompleted })
      .where(eq(codingQuestions.id, id))
      .returning();

    if (nextCompleted) {
      await awardActivityPoints({
        userId: req.user!.id,
        points: 30,
        eventType: 'coding_completed',
        referenceKey: `coding_question_${id}`,
        description: `Solved coding challenge: ${updated.title} (${updated.language.toUpperCase()})`,
      });
    }

    res.json({ question: updated });
  } catch (error) {
    console.error('Complete coding practice failed:', error);
    res.status(500).json({ error: 'Failed to update practice question status.' });
  }
});

router.delete('/coding/sessions/:id', async (req: AuthRequest, res: Response) => {
  const id = Number(req.params.id);
  if (!Number.isInteger(id) || id <= 0) {
    res.status(400).json({ error: 'Invalid session ID.' });
    return;
  }
  await db
    .delete(codingSessions)
    .where(and(eq(codingSessions.id, id), eq(codingSessions.userId, req.user!.id)));
  res.json({ ok: true });
});

router.delete('/coding/practice/:id', async (req: AuthRequest, res: Response) => {
  const id = Number(req.params.id);
  if (!Number.isInteger(id) || id <= 0) {
    res.status(400).json({ error: 'Invalid question ID.' });
    return;
  }
  await db
    .delete(codingQuestions)
    .where(and(eq(codingQuestions.id, id), eq(codingQuestions.userId, req.user!.id)));
  res.json({ ok: true });
});

// ==============================
// MODULE 4: AI VOICE ASSISTANT
// ==============================
router.get('/voice/logs', async (req: AuthRequest, res: Response) => {
  try {
    const logs = await db
      .select()
      .from(voiceInteractionLogs)
      .where(eq(voiceInteractionLogs.userId, req.user!.id))
      .orderBy(desc(voiceInteractionLogs.createdAt))
      .limit(30);
    res.json({ logs });
  } catch (error) {
    console.error('Load voice logs failed:', error);
    res.status(500).json({ error: 'Failed to load voice interaction history.' });
  }
});

const voiceAskSchema = z.object({
  transcript: z.string().trim().min(2).max(2000),
  inputMode: z.enum(['voice', 'text']).default('voice'),
  ttsUsed: z.boolean().default(true),
  subjectName: z.string().trim().max(100).optional().default('General'),
});

router.post('/voice/ask', async (req: AuthRequest, res: Response) => {
  const parsed = voiceAskSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Please provide a valid spoken or typed question.' });
    return;
  }

  const { transcript, inputMode, ttsUsed, subjectName } = parsed.data;

  try {
    const response = await generateStructuredContent({
      contents: `Academic Subject Context: ${subjectName}\nStudent Question: ${transcript}\nProvide a clear, spoken-friendly academic explanation in 3-5 concise sentences with one concrete example.`,
      systemInstruction:
        'You are StudySync AI Voice Tutor. Keep explanations clear, conversational for text-to-speech playback, and technically accurate for B.Tech Computer Science students.',
      responseSchema: {
        type: Type.OBJECT,
        properties: {
          answer: { type: Type.STRING },
        },
        required: ['answer'],
      },
    });

    const parsedJson = parseGeminiJson<{ answer?: string }>(response.text);
    const aiResponse =
      parsedJson.answer?.trim() || 'I could not generate a spoken response. Please try again.';

    const [log] = await db
      .insert(voiceInteractionLogs)
      .values({
        userId: req.user!.id,
        transcript,
        aiResponse,
        inputMode,
        ttsUsed,
        subjectName,
      })
      .returning();

    await db.insert(activityLogs).values({
      userId: req.user!.id,
      actionType: 'voice_query',
      entityType: 'voice_log',
      entityId: log.id,
      summary: `Voice Assistant (${inputMode}): "${transcript.slice(0, 70)}"`,
    });

    res.status(201).json({ log });
  } catch (err) {
    const formatted = formatGeminiError(err);
    res.status(formatted.status).json({ error: formatted.message });
  }
});

export default router;
