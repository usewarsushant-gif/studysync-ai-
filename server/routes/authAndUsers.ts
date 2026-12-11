import { Router } from 'express';
import type { Response } from 'express';
import { and, desc, eq } from 'drizzle-orm';
import { z } from 'zod';
import type { AuthRequest } from '../middleware/auth.ts';
import { db } from '../../src/db/index.ts';
import {
  announcements,
  studentSubjects,
  subjects,
  users,
} from '../../src/db/schema.ts';
import { ensureDefaultSubjects, seedUserDemoWorkspace } from '../services/seedService.ts';
import { dispatchAutomationEvent } from '../services/automationEngine.ts';

const router = Router();

router.get('/auth/me', async (req: AuthRequest, res: Response) => {
  const user = req.user!;
  if (user.id <= 0) {
    res.json({
      user,
      enrollments: [],
      subjects: [],
      announcements: [],
    });
    return;
  }

  try {
    await ensureDefaultSubjects(user.id);

    const [enrollments, allSubjects, recentAnnouncements] = await Promise.all([
      db
        .select({
          id: studentSubjects.id,
          subjectId: studentSubjects.subjectId,
          examDate: studentSubjects.examDate,
          targetGrade: studentSubjects.targetGrade,
          code: subjects.code,
          name: subjects.name,
          difficulty: subjects.difficulty,
          credits: subjects.credits,
        })
        .from(studentSubjects)
        .innerJoin(subjects, eq(studentSubjects.subjectId, subjects.id))
        .where(eq(studentSubjects.userId, user.id)),
      db.select().from(subjects),
      db.select().from(announcements).orderBy(desc(announcements.createdAt)).limit(6),
    ]);

    res.json({
      user,
      enrollments,
      subjects: allSubjects,
      announcements: recentAnnouncements,
    });
  } catch (error) {
    console.error('Failed to fetch auth context:', error);
    res.json({
      user,
      enrollments: [],
      subjects: [],
      announcements: [],
    });
  }
});

router.post('/auth/seed-demo', async (req: AuthRequest, res: Response) => {
  try {
    await seedUserDemoWorkspace(req.user!);
    res.json({ ok: true, message: 'Demonstration academic dataset loaded.' });
  } catch (error) {
    console.error('Seed demo error:', error);
    res.status(500).json({ error: 'Failed to seed demonstration dataset.' });
  }
});

const profileSchema = z.object({
  displayName: z.string().trim().min(1).max(100),
  branch: z.string().trim().min(1).max(100),
  semester: z.string().trim().min(1).max(40),
  college: z.string().trim().max(150).optional().default(''),
  dailyStudyGoalHours: z.number().min(0.5).max(16),
});

router.patch('/users/profile', async (req: AuthRequest, res: Response) => {
  const parsed = profileSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Invalid profile data.', details: parsed.error.flatten().fieldErrors });
    return;
  }

  try {
    const [updated] = await db
      .update(users)
      .set({
        displayName: parsed.data.displayName,
        branch: parsed.data.branch,
        semester: parsed.data.semester,
        college: parsed.data.college,
        dailyStudyGoalHours: parsed.data.dailyStudyGoalHours,
        updatedAt: new Date(),
      })
      .where(eq(users.id, req.user!.id))
      .returning();

    if (updated.dailyStudyGoalHours !== req.user!.dailyStudyGoalHours) {
      void dispatchAutomationEvent(req.user!.id, 'schedule_change', {
        triggerReason: `Daily study goal updated to ${updated.dailyStudyGoalHours}h/day`,
      }).catch((err) => console.error('Profile schedule automation trigger failed:', err));
    }

    res.json({ user: updated });
  } catch (error) {
    console.error('Profile update failed:', error);
    res.status(500).json({ error: 'Database update failed. Please try again later.' });
  }
});

const enrollmentSchema = z.object({
  subjectId: z.number().int().positive(),
  examDate: z.string().regex(/^(\d{4}-\d{2}-\d{2})?$/),
  targetGrade: z.string().trim().min(1).max(10).optional().default('A'),
});

router.post('/users/enrollments', async (req: AuthRequest, res: Response) => {
  const parsed = enrollmentSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Invalid subject enrollment payload.' });
    return;
  }

  try {
    const [row] = await db
      .insert(studentSubjects)
      .values({
        userId: req.user!.id,
        subjectId: parsed.data.subjectId,
        examDate: parsed.data.examDate,
        targetGrade: parsed.data.targetGrade,
      })
      .onConflictDoUpdate({
        target: [studentSubjects.userId, studentSubjects.subjectId],
        set: {
          examDate: parsed.data.examDate,
          targetGrade: parsed.data.targetGrade,
        },
      })
      .returning();

    void dispatchAutomationEvent(req.user!.id, 'schedule_change', {
      subjectId: parsed.data.subjectId,
      triggerReason: `Exam date updated (${parsed.data.examDate || 'cleared'})`,
    }).catch((err) => console.error('Enrollment schedule automation trigger failed:', err));

    res.json({ enrollment: row });
  } catch (error) {
    console.error('Enrollment upsert failed:', error);
    res.status(500).json({ error: 'Failed to save subject enrollment.' });
  }
});

router.delete('/users/enrollments/:subjectId', async (req: AuthRequest, res: Response) => {
  const subjectId = Number(req.params.subjectId);
  if (!Number.isInteger(subjectId) || subjectId <= 0) {
    res.status(400).json({ error: 'Invalid subjectId.' });
    return;
  }

  try {
    await db
      .delete(studentSubjects)
      .where(and(eq(studentSubjects.userId, req.user!.id), eq(studentSubjects.subjectId, subjectId)));
    res.json({ ok: true });
  } catch (error) {
    console.error('Enrollment delete failed:', error);
    res.status(500).json({ error: 'Failed to remove subject enrollment.' });
  }
});

router.get('/subjects', async (req: AuthRequest, res: Response) => {
  if (req.user!.id <= 0) {
    res.json({ subjects: [] });
    return;
  }
  try {
    const all = await ensureDefaultSubjects(req.user!.id);
    res.json({ subjects: all });
  } catch (error) {
    console.error('List subjects failed:', error);
    res.json({ subjects: [] });
  }
});

export default router;
