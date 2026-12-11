import { Router } from 'express';
import type { Request, Response } from 'express';
import { Type } from '@google/genai';
import multer from 'multer';
import { z } from 'zod';
import { rateLimit } from '../middleware/rateLimit.ts';
import {
  formatGeminiError,
  generateStructuredContent,
  parseGeminiJson,
} from '../services/geminiClient.ts';
import {
  chunkTextByPages,
  cosineSimilarity,
  embedTexts,
  extractPdfPages,
} from '../services/ragService.ts';

const router = Router();
router.use(rateLimit(60, 60_000));

const pdfUpload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 10 * 1024 * 1024 },
  fileFilter: (_req, file, cb) => {
    if (
      file.mimetype === 'application/pdf' ||
      file.originalname.toLowerCase().endsWith('.pdf')
    ) {
      cb(null, true);
    } else {
      cb(new Error('Only PDF files (.pdf) are allowed.'));
    }
  },
});

const resumeUpload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 5 * 1024 * 1024 },
  fileFilter: (_req, file, cb) => {
    const lower = file.originalname.toLowerCase();
    if (
      file.mimetype === 'application/pdf' ||
      file.mimetype === 'text/plain' ||
      lower.endsWith('.pdf') ||
      lower.endsWith('.txt')
    ) {
      cb(null, true);
    } else {
      cb(new Error('Only .pdf and .txt resume files up to 5MB are allowed.'));
    }
  },
});

// 1. Stateless Quiz Generation
const quizSchema = z.object({
  subjectName: z.string().trim().min(1).max(100),
  topic: z.string().trim().min(2).max(160),
  difficulty: z.enum(['easy', 'medium', 'hard']).default('medium'),
  questionCount: z.number().int().min(3).max(15).default(5),
});

router.post('/quiz/generate', async (req: Request, res: Response) => {
  const parsed = quizSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Invalid quiz parameters.' });
    return;
  }
  const { subjectName, topic, difficulty, questionCount } = parsed.data;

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
      .slice(0, 15)
      .map((q) => ({
        questionText: q.questionText.slice(0, 600),
        optionsJson: q.options.map((o) => String(o).slice(0, 250)),
        correctIndex: Math.min(3, Math.max(0, Math.round(Number(q.correctIndex) || 0))),
        explanation: q.explanation.slice(0, 700),
      }));

    if (validQuestions.length === 0) {
      res.status(502).json({ error: 'Gemini did not return valid MCQs. Please retry.' });
      return;
    }

    res.status(200).json({ questions: validQuestions });
  } catch (err) {
    const formatted = formatGeminiError(err);
    res.status(formatted.status).json({ error: formatted.message });
  }
});

// 2. Stateless Study Plan Generation
const studyPlanSchema = z.object({
  title: z.string().trim().min(1).max(160),
  dailyHours: z.number().min(1).max(16),
  daysCount: z.number().int().min(3).max(14).default(7),
  focusNotes: z.string().trim().max(400).optional().default(''),
  weakSummary: z.string().trim().max(600).optional().default(''),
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

router.post('/study-plan/generate', async (req: Request, res: Response) => {
  const parsed = studyPlanSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Invalid study plan parameters.' });
    return;
  }

  const { title, dailyHours, daysCount, focusNotes, weakSummary, subjectsInput } = parsed.data;
  try {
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

    const sessions = (parsedPlan.sessions ?? []).slice(0, 40).map((s) => ({
      subjectName: s.subjectName.slice(0, 100),
      dayLabel: s.dayLabel.slice(0, 30),
      sessionDate: /^\d{4}-\d{2}-\d{2}$/.test(s.sessionDate) ? s.sessionDate : todayIso,
      topic: s.topic.slice(0, 200),
      durationHours: Math.min(8, Math.max(0.5, Number(s.durationHours) || 1.5)),
      sessionType: s.sessionType.slice(0, 50),
      breakSuggestion: s.breakSuggestion.slice(0, 120),
      priorityRank: Math.max(1, Math.round(Number(s.priorityRank) || 1)),
      notes: s.notes.slice(0, 400),
    }));

    if (sessions.length === 0) {
      res.status(502).json({ error: 'Failed to generate valid study sessions.' });
      return;
    }

    res.status(200).json({ sessions });
  } catch (err) {
    const formatted = formatGeminiError(err);
    res.status(formatted.status).json({ error: formatted.message });
  }
});

// 3. Stateless Coding Assistant
const analyzeCodeSchema = z.object({
  language: z.enum(['c', 'cpp', 'python', 'java', 'javascript']),
  mode: z.enum(['explain', 'debug', 'optimize', 'concept']),
  title: z.string().trim().max(120).optional().default(''),
  codeSnippet: z.string().max(15000).optional().default(''),
  prompt: z.string().trim().max(2000).optional().default(''),
});

router.post('/coding/analyze', async (req: Request, res: Response) => {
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
      title || (prompt ? prompt.slice(0, 70) : `${language.toUpperCase()} ${mode} session`);

    res.status(200).json({
      title: sessionTitle,
      aiResponseJson: {
        summary: aiJson.summary ?? '',
        explanation: aiJson.explanation ?? '',
        issues: aiJson.issues ?? [],
        optimizedCode: aiJson.optimizedCode ?? '',
        complexity: aiJson.complexity ?? '',
        stepByStep: aiJson.stepByStep ?? [],
      },
    });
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

router.post('/coding/practice', async (req: Request, res: Response) => {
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

    res.status(200).json({
      question: {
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
      },
    });
  } catch (err) {
    const formatted = formatGeminiError(err);
    res.status(formatted.status).json({ error: formatted.message });
  }
});

// 4. Stateless Voice Assistant
const voiceAskSchema = z.object({
  transcript: z.string().trim().min(2).max(2000),
  subjectName: z.string().trim().max(100).optional().default('General'),
});

router.post('/voice/ask', async (req: Request, res: Response) => {
  const parsed = voiceAskSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Please provide a valid spoken or typed question.' });
    return;
  }

  const { transcript, subjectName } = parsed.data;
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
    const answerText =
      parsedJson.answer?.trim() || 'I could not generate a spoken response. Please try again.';
    res.status(200).json({ answerText });
  } catch (err) {
    const formatted = formatGeminiError(err);
    res.status(formatted.status).json({ error: formatted.message });
  }
});

// 5. Stateless Career Roadmap & Resume Analyzer
const roadmapSchema = z.object({
  targetRole: z.string().trim().min(2).max(120),
  careerInterests: z.array(z.string().trim().min(1).max(80)).min(1).max(10),
  currentSkills: z.array(z.string().trim().min(1).max(80)).max(25),
});

router.post('/career/roadmap', async (req: Request, res: Response) => {
  const parsed = roadmapSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Invalid career roadmap input.' });
    return;
  }

  const { targetRole, careerInterests, currentSkills } = parsed.data;
  try {
    const aiRes = await generateStructuredContent({
      contents: [
        `Target Role: ${targetRole}`,
        `Career Interests: ${careerInterests.join(', ')}`,
        `Current Skills: ${currentSkills.join(', ') || 'Entry-level CSE student'}`,
        'Create: (1) missingSkills list, (2) a 4-phase actionable career learning roadmap (phase, title, duration, tasks, resources), (3) 5 targeted technical interview questions with topic & guidance, (4) 4 HR interview questions with guidance, and (5) 4 concrete internship preparation tips.',
      ].join('\n\n'),
      systemInstruction:
        'You are a university placement and engineering career coach. Output valid JSON matching the schema.',
      responseSchema: {
        type: Type.OBJECT,
        properties: {
          missingSkills: { type: Type.ARRAY, items: { type: Type.STRING } },
          roadmap: {
            type: Type.ARRAY,
            items: {
              type: Type.OBJECT,
              properties: {
                phase: { type: Type.STRING },
                title: { type: Type.STRING },
                duration: { type: Type.STRING },
                tasks: { type: Type.ARRAY, items: { type: Type.STRING } },
                resources: { type: Type.ARRAY, items: { type: Type.STRING } },
              },
              required: ['phase', 'title', 'duration', 'tasks', 'resources'],
            },
          },
          technicalQuestions: {
            type: Type.ARRAY,
            items: {
              type: Type.OBJECT,
              properties: {
                question: { type: Type.STRING },
                topic: { type: Type.STRING },
                guidance: { type: Type.STRING },
              },
              required: ['question', 'topic', 'guidance'],
            },
          },
          hrQuestions: {
            type: Type.ARRAY,
            items: {
              type: Type.OBJECT,
              properties: {
                question: { type: Type.STRING },
                guidance: { type: Type.STRING },
              },
              required: ['question', 'guidance'],
            },
          },
          internshipTips: { type: Type.ARRAY, items: { type: Type.STRING } },
        },
        required: [
          'missingSkills',
          'roadmap',
          'technicalQuestions',
          'hrQuestions',
          'internshipTips',
        ],
      },
    });

    const aiJson = parseGeminiJson<{
      missingSkills?: string[];
      roadmap?: Array<{
        phase: string;
        title: string;
        duration: string;
        tasks: string[];
        resources: string[];
      }>;
      technicalQuestions?: Array<{ question: string; topic: string; guidance: string }>;
      hrQuestions?: Array<{ question: string; guidance: string }>;
      internshipTips?: string[];
    }>(aiRes.text);

    res.status(200).json({
      missingSkillsJson: (aiJson.missingSkills ?? []).slice(0, 15),
      roadmapJson: (aiJson.roadmap ?? []).slice(0, 6),
      interviewPrepJson: {
        technicalQuestions: (aiJson.technicalQuestions ?? []).slice(0, 8),
        hrQuestions: (aiJson.hrQuestions ?? []).slice(0, 6),
        internshipTips: (aiJson.internshipTips ?? []).slice(0, 6),
      },
    });
  } catch (err) {
    const formatted = formatGeminiError(err);
    res.status(formatted.status).json({ error: formatted.message });
  }
});

router.post(
  '/career/resume-analyze',
  (req, res, next) => {
    resumeUpload.single('file')(req, res, (err) => {
      if (err) {
        res.status(400).json({ error: err instanceof Error ? err.message : 'Invalid resume file.' });
        return;
      }
      next();
    });
  },
  async (req: Request, res: Response) => {
    const file = req.file;
    if (!file) {
      res.status(400).json({ error: 'Please select a .pdf or .txt resume file.' });
      return;
    }

    const targetRole = String(req.body?.targetRole || 'Software Engineer').trim().slice(0, 120);
    try {
      let extractedText = '';
      if (file.originalname.toLowerCase().endsWith('.pdf') || file.mimetype === 'application/pdf') {
        const pdfRes = await extractPdfPages(file.buffer);
        extractedText = pdfRes.fullText;
      } else {
        extractedText = file.buffer.toString('utf8');
      }

      const cleanedText = extractedText.trim().slice(0, 30000);
      if (cleanedText.length < 20) {
        res.status(400).json({ error: 'Could not extract readable text from the uploaded resume.' });
        return;
      }

      const aiRes = await generateStructuredContent({
        contents: [
          `Target Career Role: ${targetRole}`,
          `Resume Content:\n${cleanedText}`,
          'Extract structured resume profile (headline, skills, education, projects, experience), compute an explainable role match score (0-100) based strictly on listed skills & projects vs the target role, identify missing technical skills, and provide 4-6 specific resume & skill improvement recommendations.',
        ].join('\n\n'),
        systemInstruction:
          'You are a technical career advisor for B.Tech CSE undergraduates. Extract only facts present in the resume and return valid JSON.',
        responseSchema: {
          type: Type.OBJECT,
          properties: {
            headline: { type: Type.STRING },
            skills: { type: Type.ARRAY, items: { type: Type.STRING } },
            education: { type: Type.ARRAY, items: { type: Type.STRING } },
            projects: { type: Type.ARRAY, items: { type: Type.STRING } },
            experience: { type: Type.ARRAY, items: { type: Type.STRING } },
            missingSkills: { type: Type.ARRAY, items: { type: Type.STRING } },
            recommendations: { type: Type.ARRAY, items: { type: Type.STRING } },
            matchScore: { type: Type.INTEGER },
          },
          required: [
            'headline',
            'skills',
            'education',
            'projects',
            'experience',
            'missingSkills',
            'recommendations',
            'matchScore',
          ],
        },
      });

      const parsed = parseGeminiJson<{
        headline?: string;
        skills?: string[];
        education?: string[];
        projects?: string[];
        experience?: string[];
        missingSkills?: string[];
        recommendations?: string[];
        matchScore?: number;
      }>(aiRes.text);

      res.status(200).json({
        fileName: file.originalname.slice(0, 180),
        fileSizeBytes: file.size,
        extractedText: cleanedText,
        parsedProfileJson: {
          headline: parsed.headline ?? '',
          skills: (parsed.skills ?? []).slice(0, 30),
          education: parsed.education ?? [],
          projects: parsed.projects ?? [],
          experience: parsed.experience ?? [],
        },
        targetRole,
        missingSkillsJson: (parsed.missingSkills ?? []).slice(0, 15),
        recommendationsJson: (parsed.recommendations ?? []).slice(0, 10),
        matchScore: Math.min(100, Math.max(0, Math.round(Number(parsed.matchScore) || 55))),
      });
    } catch (err) {
      const formatted = formatGeminiError(err);
      res.status(formatted.status).json({ error: formatted.message });
    }
  }
);

// 6. Stateless Exam Prep AI Plan & Mock Test Generation
const examAiPlanSchema = z.object({
  subjectName: z.string().trim().min(1).max(120),
  examDate: z.string().trim().max(30).optional().default(''),
  targetScore: z.number().int().min(40).max(100).default(80),
  topics: z
    .array(
      z.object({
        unitName: z.string(),
        topicName: z.string(),
        weightage: z.string(),
        completed: z.boolean(),
      })
    )
    .max(60),
  docExcerpt: z.string().max(8000).optional().default(''),
});

router.post('/exam-prep/ai-plan', async (req: Request, res: Response) => {
  const parsed = examAiPlanSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Invalid exam revision plan request.' });
    return;
  }

  const { subjectName, examDate, targetScore, topics, docExcerpt } = parsed.data;
  try {
    const aiRes = await generateStructuredContent({
      contents: [
        `Subject: ${subjectName} | Exam Date: ${examDate || 'Upcoming'} | Target: ${targetScore}%`,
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

    res.status(200).json({
      importantTopicsJson: (aiJson.importantTopics ?? []).slice(0, 10),
      revisionPlanJson: (aiJson.revisionPlan ?? []).slice(0, 7),
    });
  } catch (err) {
    const formatted = formatGeminiError(err);
    res.status(formatted.status).json({ error: formatted.message });
  }
});

const mockTestGenSchema = z.object({
  subjectName: z.string().trim().min(1).max(120),
  topicNames: z.array(z.string().trim()).max(20),
  questionCount: z.number().int().min(4).max(12).default(6),
});

router.post('/exam-prep/mock-test', async (req: Request, res: Response) => {
  const parsed = mockTestGenSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Invalid mock test request.' });
    return;
  }

  const { subjectName, topicNames, questionCount } = parsed.data;
  try {
    const aiRes = await generateStructuredContent({
      contents: `Generate a ${questionCount}-question timed mock examination for B.Tech CSE subject "${subjectName}" covering these syllabus topics: ${topicNames.join(', ') || subjectName}. Each question must include topic, questionText, 4 options, correctIndex (0..3), and explanation.`,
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

    const questions = (aiJson.questions ?? [])
      .filter((q) => Array.isArray(q.options) && q.options.length === 4)
      .slice(0, questionCount)
      .map((q) => ({
        topic: (q.topic || subjectName).slice(0, 120),
        questionText: q.questionText.slice(0, 600),
        options: q.options.map((o) => String(o).slice(0, 250)),
        correctIndex: Math.min(3, Math.max(0, Math.round(Number(q.correctIndex) || 0))),
        explanation: q.explanation.slice(0, 600),
      }));

    if (questions.length === 0) {
      res.status(502).json({ error: 'Gemini did not return valid mock exam questions.' });
      return;
    }

    res.status(200).json({
      title: (aiJson.title || `${subjectName} Mock Test`).slice(0, 160),
      questions,
    });
  } catch (err) {
    const formatted = formatGeminiError(err);
    res.status(formatted.status).json({ error: formatted.message });
  }
});

// 7. Stateless PDF Extract + Embed + Summarize + RAG Chat (stored client-side in IndexedDB/localStorage)
router.post(
  '/pdf/extract-and-embed',
  (req, res, next) => {
    pdfUpload.single('file')(req, res, (err) => {
      if (err) {
        res.status(400).json({ error: err instanceof Error ? err.message : 'Invalid PDF file.' });
        return;
      }
      next();
    });
  },
  async (req: Request, res: Response) => {
    const file = req.file;
    if (!file) {
      res.status(400).json({ error: 'Please select a PDF file to upload.' });
      return;
    }

    const title = String(req.body?.title || file.originalname).trim().slice(0, 200);
    try {
      const { pages, fullText, pageCount } = await extractPdfPages(file.buffer);
      if (!fullText || fullText.length < 20) {
        res.status(400).json({ error: 'Could not extract readable text from the PDF.' });
        return;
      }

      const chunks = chunkTextByPages(pages.length > 0 ? pages : [fullText], 750, 120).slice(0, 120);
      const vectors = await embedTexts(chunks.map((c) => c.content));

      res.status(200).json({
        title,
        fileName: file.originalname.slice(0, 180),
        fileSizeBytes: file.size,
        pageCount,
        rawText: fullText.slice(0, 120000),
        chunks: chunks.map((c, idx) => ({
          chunkIndex: c.chunkIndex,
          pageNumber: c.pageNumber,
          content: c.content,
          embedding: vectors[idx] ?? [],
        })),
      });
    } catch (err) {
      const formatted = formatGeminiError(err);
      res.status(formatted.status).json({ error: formatted.message });
    }
  }
);

const summarizeSchema = z.object({
  documentTitle: z.string().trim().min(1).max(200),
  pageCount: z.number().int().min(1).default(1),
  rawText: z.string().min(20).max(120000),
});

router.post('/pdf/summarize', async (req: Request, res: Response) => {
  const parsed = summarizeSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Invalid PDF summarization payload.' });
    return;
  }

  const { documentTitle, pageCount, rawText } = parsed.data;
  try {
    const textSlice = rawText.slice(0, 45000);
    const response = await generateStructuredContent({
      contents: `Analyze the academic document "${documentTitle}" (${pageCount} pages) and extract structured study intelligence.\n\nDocument Text:\n${textSlice}`,
      systemInstruction:
        'You are a university engineering curriculum analyst. Generate accurate chapter-wise summaries, important topics, key definitions, revision notes, important concepts, and exam Q&A pairs strictly from the document text.',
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

    const parsedJson = parseGeminiJson<{
      chapterSummaries?: Array<{ chapter: string; summary: string }>;
      importantTopics?: string[];
      keyDefinitions?: Array<{ term: string; definition: string }>;
      revisionNotes?: string;
      qaSet?: Array<{ question: string; answer: string }>;
      importantConcepts?: string[];
    }>(response.text);

    res.status(200).json({
      chapterSummariesJson: parsedJson.chapterSummaries ?? [],
      importantTopicsJson: parsedJson.importantTopics ?? [],
      keyDefinitionsJson: parsedJson.keyDefinitions ?? [],
      revisionNotes: parsedJson.revisionNotes ?? '',
      qaSetJson: parsedJson.qaSet ?? [],
      importantConceptsJson: parsedJson.importantConcepts ?? [],
    });
  } catch (err) {
    const formatted = formatGeminiError(err);
    res.status(formatted.status).json({ error: formatted.message });
  }
});

const ragChatSchema = z.object({
  question: z.string().trim().min(1).max(3000),
  history: z
    .array(
      z.object({
        role: z.enum(['user', 'assistant']),
        content: z.string().max(4000),
      })
    )
    .max(12)
    .optional()
    .default([]),
  chunks: z
    .array(
      z.object({
        chunkId: z.number(),
        documentId: z.number(),
        documentTitle: z.string(),
        pageNumber: z.number(),
        content: z.string(),
        embedding: z.array(z.number()),
      })
    )
    .max(250)
    .optional()
    .default([]),
});

router.post('/rag/chat', async (req: Request, res: Response) => {
  const parsed = ragChatSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Invalid RAG chat request.' });
    return;
  }

  const { question, history, chunks } = parsed.data;
  try {
    let retrieved: Array<{
      documentId: number;
      documentTitle: string;
      pageNumber: number;
      similarity: number;
      content: string;
    }> = [];

    if (chunks.length > 0) {
      const [queryVector] = await embedTexts([question]);
      if (queryVector?.length) {
        retrieved = chunks
          .map((c) => ({
            documentId: c.documentId,
            documentTitle: c.documentTitle,
            pageNumber: c.pageNumber,
            content: c.content,
            similarity: cosineSimilarity(queryVector, c.embedding),
          }))
          .filter((r) => r.similarity >= 0.28)
          .sort((a, b) => b.similarity - a.similarity)
          .slice(0, 5);
      }
    }

    const recentHistory = history
      .slice(-6)
      .map((m) => `${m.role === 'user' ? 'Student' : 'Assistant'}: ${m.content}`)
      .join('\n\n');

    const sufficientContext = retrieved.length > 0;
    const contextBlock = retrieved
      .map(
        (c, idx) =>
          `[Source ${idx + 1} | Document: "${c.documentTitle}" | Page ${c.pageNumber} | Similarity: ${(c.similarity * 100).toFixed(0)}%]\n${c.content}`
      )
      .join('\n\n---\n\n');

    const prompt = sufficientContext
      ? [
          recentHistory ? `Conversation History:\n${recentHistory}\n` : '',
          `Retrieved Document Context:\n${contextBlock}\n`,
          `Student Question: ${question}`,
          'Instructions: Answer accurately using ONLY the retrieved document context above. Cite sources inline as [Document Title, Page X]. If a sub-part of the question is not covered in the retrieved snippets, explicitly state what is missing rather than guessing. Also provide 3 concise suggested follow-up questions.',
        ]
          .filter(Boolean)
          .join('\n')
      : [
          `Student Question: ${question}`,
          'No relevant document chunks exceeded the retrieval threshold in the student’s uploaded PDFs.',
          'Instructions: Clearly state that the uploaded documents do not contain sufficient information to answer this question with document citations, and briefly advise which topic or PDF notes the student should upload. Suggest 3 questions related to uploading or querying study materials.',
        ].join('\n');

    const aiRes = await generateStructuredContent({
      contents: prompt,
      systemInstruction:
        'You are StudySync AI RAG Knowledge Assistant. Never fabricate document support or invent page numbers. Return JSON matching the schema.',
      responseSchema: {
        type: Type.OBJECT,
        properties: {
          answer: { type: Type.STRING },
          followUpQuestions: { type: Type.ARRAY, items: { type: Type.STRING } },
        },
        required: ['answer', 'followUpQuestions'],
      },
    });

    const parsedAi = parseGeminiJson<{
      answer?: string;
      followUpQuestions?: string[];
    }>(aiRes.text);

    res.status(200).json({
      answer:
        parsedAi.answer?.trim() ||
        (sufficientContext
          ? 'Answer generated from retrieved context.'
          : 'Your uploaded PDFs do not contain sufficient information to answer this question.'),
      citations: retrieved.map((r) => ({
        documentId: r.documentId,
        documentTitle: r.documentTitle,
        pageNumber: r.pageNumber,
        similarity: Number(r.similarity.toFixed(3)),
        snippet: r.content.slice(0, 220),
      })),
      sufficientContext,
      followUpQuestions: (parsedAi.followUpQuestions ?? []).slice(0, 3),
    });
  } catch (err) {
    const formatted = formatGeminiError(err);
    res.status(formatted.status).json({ error: formatted.message });
  }
});

// 8. Stateless Weekly Performance Report AI Summary
const weeklyReportSchema = z.object({
  avgQuizScore: z.number(),
  studyHours: z.number(),
  tasksCompleted: z.number(),
  tasksTotal: z.number(),
  weakTopics: z.array(z.string()).max(15),
  attendancePct: z.number().optional().default(0),
});

router.post('/automation/weekly-report', async (req: Request, res: Response) => {
  const parsed = weeklyReportSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Invalid weekly report metrics.' });
    return;
  }

  const m = parsed.data;
  try {
    const aiRes = await generateStructuredContent({
      contents: `Summarize this student's weekly academic performance: Avg Quiz ${m.avgQuizScore}%, Study Hours ${m.studyHours}h, Tasks ${m.tasksCompleted}/${m.tasksTotal}, Attendance ${m.attendancePct}%, Weak Topics: ${m.weakTopics.join(', ') || 'None detected yet'}.`,
      systemInstruction:
        'You are an academic and career mentor. Return a short 2-sentence executive summary and 3 actionable personalized improvement suggestions in JSON.',
      responseSchema: {
        type: Type.OBJECT,
        properties: {
          aiSummary: { type: Type.STRING },
          improvementSuggestions: { type: Type.ARRAY, items: { type: Type.STRING } },
        },
        required: ['aiSummary', 'improvementSuggestions'],
      },
    });

    const parsedAi = parseGeminiJson<{
      aiSummary?: string;
      improvementSuggestions?: string[];
    }>(aiRes.text);

    res.status(200).json({
      aiSummary:
        parsedAi.aiSummary?.trim() ||
        'Weekly metrics compiled. Keep tracking quizzes, tasks, and study sessions to unlock personalized focus insights.',
      improvementSuggestions: (parsedAi.improvementSuggestions ?? []).slice(0, 4),
    });
  } catch (err) {
    const formatted = formatGeminiError(err);
    res.status(formatted.status).json({ error: formatted.message });
  }
});

export default router;
