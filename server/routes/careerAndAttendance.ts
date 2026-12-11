import { Router } from 'express';
import type { Response } from 'express';
import multer from 'multer';
import { Type } from '@google/genai';
import { and, desc, eq } from 'drizzle-orm';
import { z } from 'zod';
import type { AuthRequest } from '../middleware/auth.ts';
import { db } from '../../src/db/index.ts';
import {
  activityLogs,
  attendanceRecords,
  attendanceSubjects,
  automationPreferences,
  careerProfiles,
  resumes,
} from '../../src/db/schema.ts';
import { computeSubjectAttendanceStats } from '../services/attendanceAnalytics.ts';
import { dispatchAutomationEvent } from '../services/automationEngine.ts';
import {
  formatGeminiError,
  generateStructuredContent,
  parseGeminiJson,
} from '../services/geminiClient.ts';
import { extractPdfPages } from '../services/ragService.ts';

const router = Router();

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

// =======================================
// MODULE 2: AI CAREER & RESUME ASSISTANT
// =======================================
router.get('/career/overview', async (req: AuthRequest, res: Response) => {
  const userId = req.user!.id;
  try {
    let [profile] = await db
      .select()
      .from(careerProfiles)
      .where(eq(careerProfiles.userId, userId));

    if (!profile) {
      [profile] = await db
        .insert(careerProfiles)
        .values({
          userId,
          targetRole: 'Full-Stack Software Engineer',
          careerInterestsJson: ['Full-Stack Web Development', 'Backend APIs', 'Cloud & AI'],
          currentSkillsJson: ['C++', 'Python', 'SQL', 'React'],
          missingSkillsJson: [],
          roadmapJson: [],
          interviewPrepJson: { technicalQuestions: [], hrQuestions: [], internshipTips: [] },
        })
        .returning();
    }

    const resumeRows = await db
      .select()
      .from(resumes)
      .where(eq(resumes.userId, userId))
      .orderBy(desc(resumes.createdAt))
      .limit(10);

    res.json({ profile, resumes: resumeRows });
  } catch (error) {
    console.error('Career overview failed:', error);
    res.status(500).json({ error: 'Failed to load career development profile.' });
  }
});

router.post(
  '/career/resume/upload',
  (req, res, next) => {
    resumeUpload.single('file')(req, res, (err) => {
      if (err) {
        res.status(400).json({ error: err instanceof Error ? err.message : 'Invalid resume file.' });
        return;
      }
      next();
    });
  },
  async (req: AuthRequest, res: Response) => {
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

      const skills = (parsed.skills ?? []).slice(0, 30);
      const missingSkills = (parsed.missingSkills ?? []).slice(0, 15);
      const recommendations = (parsed.recommendations ?? []).slice(0, 10);
      const matchScore = Math.min(100, Math.max(0, Math.round(Number(parsed.matchScore) || 55)));

      const [savedResume] = await db
        .insert(resumes)
        .values({
          userId: req.user!.id,
          fileName: file.originalname.slice(0, 180),
          fileSizeBytes: file.size,
          extractedText: cleanedText,
          parsedProfileJson: {
            headline: parsed.headline ?? '',
            skills,
            education: parsed.education ?? [],
            projects: parsed.projects ?? [],
            experience: parsed.experience ?? [],
          },
          targetRole,
          missingSkillsJson: missingSkills,
          recommendationsJson: recommendations,
          matchScore,
        })
        .returning();

      await db
        .insert(careerProfiles)
        .values({
          userId: req.user!.id,
          targetRole,
          careerInterestsJson: [targetRole],
          currentSkillsJson: skills,
          missingSkillsJson: missingSkills,
          roadmapJson: [],
          interviewPrepJson: { technicalQuestions: [], hrQuestions: [], internshipTips: [] },
        })
        .onConflictDoUpdate({
          target: careerProfiles.userId,
          set: {
            targetRole,
            currentSkillsJson: skills,
            missingSkillsJson: missingSkills,
            updatedAt: new Date(),
          },
        });

      await db.insert(activityLogs).values({
        userId: req.user!.id,
        actionType: 'resume_analyzed',
        entityType: 'resume',
        entityId: savedResume.id,
        summary: `Analyzed resume "${savedResume.fileName}" for ${targetRole} (${matchScore}% skill match)`,
      });

      res.status(201).json({ resume: savedResume });
    } catch (err) {
      const formatted = formatGeminiError(err);
      res.status(formatted.status).json({ error: formatted.message });
    }
  }
);

const roadmapSchema = z.object({
  targetRole: z.string().trim().min(2).max(120),
  careerInterests: z.array(z.string().trim().min(1).max(80)).min(1).max(10),
  currentSkills: z.array(z.string().trim().min(1).max(80)).max(25),
});

router.post('/career/roadmap', async (req: AuthRequest, res: Response) => {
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

    const [profile] = await db
      .insert(careerProfiles)
      .values({
        userId: req.user!.id,
        targetRole,
        careerInterestsJson: careerInterests,
        currentSkillsJson: currentSkills,
        missingSkillsJson: aiJson.missingSkills ?? [],
        roadmapJson: aiJson.roadmap ?? [],
        interviewPrepJson: {
          technicalQuestions: aiJson.technicalQuestions ?? [],
          hrQuestions: aiJson.hrQuestions ?? [],
          internshipTips: aiJson.internshipTips ?? [],
        },
      })
      .onConflictDoUpdate({
        target: careerProfiles.userId,
        set: {
          targetRole,
          careerInterestsJson: careerInterests,
          currentSkillsJson: currentSkills,
          missingSkillsJson: aiJson.missingSkills ?? [],
          roadmapJson: aiJson.roadmap ?? [],
          interviewPrepJson: {
            technicalQuestions: aiJson.technicalQuestions ?? [],
            hrQuestions: aiJson.hrQuestions ?? [],
            internshipTips: aiJson.internshipTips ?? [],
          },
          updatedAt: new Date(),
        },
      })
      .returning();

    res.json({ profile });
  } catch (err) {
    const formatted = formatGeminiError(err);
    res.status(formatted.status).json({ error: formatted.message });
  }
});

// =======================================
// MODULE 3: SMART ATTENDANCE MANAGEMENT
// =======================================
router.get('/attendance/overview', async (req: AuthRequest, res: Response) => {
  const userId = req.user!.id;
  try {
    const [subjRows, recRows, prefRows] = await Promise.all([
      db
        .select()
        .from(attendanceSubjects)
        .where(eq(attendanceSubjects.userId, userId))
        .orderBy(attendanceSubjects.code),
      db
        .select()
        .from(attendanceRecords)
        .where(eq(attendanceRecords.userId, userId))
        .orderBy(desc(attendanceRecords.sessionDate), desc(attendanceRecords.id))
        .limit(120),
      db
        .select()
        .from(automationPreferences)
        .where(eq(automationPreferences.userId, userId))
        .limit(1),
    ]);

    const subjectsWithStats = subjRows.map((s) => {
      const subjectRecs = recRows.filter((r) => r.attendanceSubjectId === s.id);
      const stats = computeSubjectAttendanceStats(subjectRecs, s.targetPercentage);
      return {
        ...s,
        ...stats,
      };
    });

    const totalClasses = subjectsWithStats.reduce((a, s) => a + s.totalClasses, 0);
    const totalAttended = subjectsWithStats.reduce((a, s) => a + s.attendedClasses, 0);
    const overallPercentage =
      totalClasses > 0 ? Number(((totalAttended / totalClasses) * 100).toFixed(1)) : 100;

    res.json({
      subjects: subjectsWithStats,
      records: recRows,
      overallPercentage,
      shortageCount: subjectsWithStats.filter((s) => s.shortage).length,
      attendanceThreshold: prefRows[0]?.attendanceThreshold ?? 75,
    });
  } catch (error) {
    console.error('Attendance overview failed:', error);
    res.status(500).json({ error: 'Failed to load attendance records.' });
  }
});

const createAttendanceSubjectSchema = z.object({
  code: z.string().trim().min(2).max(20),
  name: z.string().trim().min(2).max(120),
  subjectId: z.number().int().positive().nullable().optional(),
  targetPercentage: z.number().int().min(50).max(99).default(75),
});

router.post('/attendance/subjects', async (req: AuthRequest, res: Response) => {
  const parsed = createAttendanceSubjectSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Invalid attendance subject payload.' });
    return;
  }

  try {
    const [created] = await db
      .insert(attendanceSubjects)
      .values({
        userId: req.user!.id,
        subjectId: parsed.data.subjectId ?? null,
        code: parsed.data.code.toUpperCase(),
        name: parsed.data.name,
        targetPercentage: parsed.data.targetPercentage,
        sourceType: 'manual',
      })
      .returning();

    res.status(201).json({ subject: created });
  } catch (error) {
    console.error('Create attendance subject failed:', error);
    res.status(500).json({ error: 'Failed to create attendance subject.' });
  }
});

const recordAttendanceSchema = z.object({
  attendanceSubjectId: z.number().int().positive(),
  sessionDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  status: z.enum(['present', 'absent']),
  sourceType: z.enum(['manual', 'verified']).optional().default('manual'),
  notes: z.string().trim().max(300).optional().default(''),
});

router.post('/attendance/records', async (req: AuthRequest, res: Response) => {
  const parsed = recordAttendanceSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Invalid attendance record payload.' });
    return;
  }

  const userId = req.user!.id;
  // Security boundary: only faculty/admin may mark a record 'verified'; student entries remain 'manual'
  const isPrivileged = req.user!.roleName === 'faculty' || req.user!.roleName === 'admin';
  const effectiveSourceType =
    isPrivileged && parsed.data.sourceType === 'verified' ? 'verified' : 'manual';

  try {
    const [subj] = await db
      .select()
      .from(attendanceSubjects)
      .where(
        and(
          eq(attendanceSubjects.id, parsed.data.attendanceSubjectId),
          eq(attendanceSubjects.userId, userId)
        )
      );
    if (!subj) {
      res.status(404).json({ error: 'Attendance subject not found.' });
      return;
    }

    const [created] = await db
      .insert(attendanceRecords)
      .values({
        userId,
        attendanceSubjectId: subj.id,
        sessionDate: parsed.data.sessionDate,
        status: parsed.data.status,
        sourceType: effectiveSourceType,
        verifiedByUserId: effectiveSourceType === 'verified' ? userId : null,
        notes: parsed.data.notes,
      })
      .returning();

    // Check shortage threshold & dispatch automation alert if dropped below target
    const subjectRecs = await db
      .select()
      .from(attendanceRecords)
      .where(eq(attendanceRecords.attendanceSubjectId, subj.id));
    const stats = computeSubjectAttendanceStats(subjectRecs, subj.targetPercentage);
    if (stats.shortage) {
      void dispatchAutomationEvent(userId, 'attendance_shortage', {
        subjectId: subj.subjectId,
        subjectName: subj.name,
        attendancePercentage: stats.percentage,
        classesNeeded: stats.classesNeeded,
        eventRef: `att_${subj.id}_${parsed.data.sessionDate}_${created.id}`,
      }).catch((err) => console.error('Attendance automation hook failed:', err));
    }

    res.status(201).json({ record: created, stats });
  } catch (error) {
    console.error('Create attendance record failed:', error);
    res.status(500).json({ error: 'Failed to record attendance.' });
  }
});

const patchAttendanceRecordSchema = z.object({
  status: z.enum(['present', 'absent']).optional(),
  sessionDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
  sourceType: z.enum(['manual', 'verified']).optional(),
  notes: z.string().trim().max(300).optional(),
});

router.patch('/attendance/records/:id', async (req: AuthRequest, res: Response) => {
  const id = Number(req.params.id);
  const parsed = patchAttendanceRecordSchema.safeParse(req.body);
  if (!Number.isInteger(id) || id <= 0 || !parsed.success) {
    res.status(400).json({ error: 'Invalid attendance update request.' });
    return;
  }

  const userId = req.user!.id;
  const isPrivileged = req.user!.roleName === 'faculty' || req.user!.roleName === 'admin';

  try {
    const [existing] = await db
      .select()
      .from(attendanceRecords)
      .where(and(eq(attendanceRecords.id, id), eq(attendanceRecords.userId, userId)));
    if (!existing) {
      res.status(404).json({ error: 'Attendance record not found.' });
      return;
    }

    // Prevent students from editing already officially verified records or escalating manual -> verified
    if (existing.sourceType === 'verified' && !isPrivileged) {
      res.status(403).json({
        error: 'Officially verified attendance records can only be modified by faculty or admin.',
      });
      return;
    }

    const nextSource =
      parsed.data.sourceType === 'verified' && isPrivileged
        ? 'verified'
        : parsed.data.sourceType === 'manual'
        ? 'manual'
        : existing.sourceType;

    const [updated] = await db
      .update(attendanceRecords)
      .set({
        status: parsed.data.status ?? existing.status,
        sessionDate: parsed.data.sessionDate ?? existing.sessionDate,
        notes: parsed.data.notes ?? existing.notes,
        sourceType: nextSource,
        verifiedByUserId: nextSource === 'verified' ? userId : null,
        updatedAt: new Date(),
      })
      .where(eq(attendanceRecords.id, id))
      .returning();

    res.json({ record: updated });
  } catch (error) {
    console.error('Update attendance record failed:', error);
    res.status(500).json({ error: 'Failed to update attendance record.' });
  }
});

router.delete('/attendance/subjects/:id', async (req: AuthRequest, res: Response) => {
  const id = Number(req.params.id);
  if (!Number.isInteger(id) || id <= 0) {
    res.status(400).json({ error: 'Invalid attendance subject ID.' });
    return;
  }
  await db
    .delete(attendanceSubjects)
    .where(and(eq(attendanceSubjects.id, id), eq(attendanceSubjects.userId, req.user!.id)));
  res.json({ ok: true });
});

router.delete('/attendance/records/:id', async (req: AuthRequest, res: Response) => {
  const id = Number(req.params.id);
  if (!Number.isInteger(id) || id <= 0) {
    res.status(400).json({ error: 'Invalid attendance record ID.' });
    return;
  }
  await db
    .delete(attendanceRecords)
    .where(and(eq(attendanceRecords.id, id), eq(attendanceRecords.userId, req.user!.id)));
  res.json({ ok: true });
});

export default router;
