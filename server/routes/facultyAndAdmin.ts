import { Router } from 'express';
import type { Response } from 'express';
import multer from 'multer';
import { desc, eq } from 'drizzle-orm';
import { z } from 'zod';
import type { AuthRequest } from '../middleware/auth.ts';
import { requireRole } from '../middleware/auth.ts';
import { db } from '../../src/db/index.ts';
import {
  activityLogs,
  announcements,
  assignments,
  documents,
  notifications,
  roles,
  studentSubjects,
  subjects,
  tasks,
  users,
} from '../../src/db/schema.ts';
import { ingestDocumentWithEmbeddings } from '../services/ragService.ts';

const router = Router();

const upload = multer({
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

// ========================
// FACULTY PANEL ENDPOINTS
// ========================
router.get(
  '/faculty/overview',
  requireRole(['faculty', 'admin']),
  async (req: AuthRequest, res: Response) => {
    try {
      const allSubjects = await db.select().from(subjects);
      const assignedSubjects =
        req.user!.roleName === 'admin'
          ? allSubjects
          : allSubjects.filter(
              (s) => s.facultyUserId === req.user!.id || s.facultyUserId === null
            );

      const [courseDocs, facultyAssignments, recentAnnouncements] = await Promise.all([
        db
          .select({
            id: documents.id,
            title: documents.title,
            fileName: documents.fileName,
            pageCount: documents.pageCount,
            subjectId: documents.subjectId,
            createdAt: documents.createdAt,
          })
          .from(documents)
          .where(eq(documents.scope, 'course_resource'))
          .orderBy(desc(documents.createdAt))
          .limit(30),
        db
          .select()
          .from(assignments)
          .orderBy(desc(assignments.createdAt))
          .limit(30),
        db
          .select()
          .from(announcements)
          .orderBy(desc(announcements.createdAt))
          .limit(20),
      ]);

      res.json({
        subjects: assignedSubjects,
        courseNotes: courseDocs,
        assignments: facultyAssignments,
        announcements: recentAnnouncements,
      });
    } catch (error) {
      console.error('Faculty overview failed:', error);
      res.status(500).json({ error: 'Failed to load faculty overview.' });
    }
  }
);

const facultyAssignmentSchema = z.object({
  subjectId: z.number().int().positive(),
  title: z.string().trim().min(2).max(160),
  description: z.string().trim().max(1000).optional().default(''),
  dueDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  maxMarks: z.number().int().min(1).max(200).default(20),
});

router.post(
  '/faculty/assignments',
  requireRole(['faculty', 'admin']),
  async (req: AuthRequest, res: Response) => {
    const parsed = facultyAssignmentSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Invalid assignment payload.' });
      return;
    }

    try {
      const [subj] = await db
        .select()
        .from(subjects)
        .where(eq(subjects.id, parsed.data.subjectId));
      if (!subj) {
        res.status(404).json({ error: 'Subject not found.' });
        return;
      }
      if (
        req.user!.roleName === 'faculty' &&
        subj.facultyUserId !== null &&
        subj.facultyUserId !== req.user!.id
      ) {
        res.status(403).json({ error: 'You are not assigned to manage this subject.' });
        return;
      }

      const [created] = await db
        .insert(assignments)
        .values({
          subjectId: subj.id,
          createdByUserId: req.user!.id,
          title: parsed.data.title,
          description: parsed.data.description,
          dueDate: parsed.data.dueDate,
          maxMarks: parsed.data.maxMarks,
        })
        .returning();

      // Fan-out task & notification to enrolled students
      const enrolled = await db
        .select()
        .from(studentSubjects)
        .where(eq(studentSubjects.subjectId, subj.id));

      for (const st of enrolled) {
        await db.insert(tasks).values({
          userId: st.userId,
          subjectId: subj.id,
          assignmentId: created.id,
          subjectName: subj.name,
          title: created.title,
          description: created.description,
          dueDate: created.dueDate,
          priority: 'high',
          status: 'pending',
        });
        await db.insert(notifications).values({
          userId: st.userId,
          category: 'deadline',
          title: `New Faculty Assignment: ${subj.code}`,
          message: `"${created.title}" is due on ${created.dueDate} (${created.maxMarks} marks).`,
        });
      }

      res.status(201).json({ assignment: created, notifiedStudents: enrolled.length });
    } catch (error) {
      console.error('Create faculty assignment failed:', error);
      res.status(500).json({ error: 'Failed to create assignment.' });
    }
  }
);

const announcementSchema = z.object({
  subjectId: z.number().int().positive().nullable().optional(),
  title: z.string().trim().min(2).max(160),
  body: z.string().trim().min(2).max(1500),
  audience: z.enum(['all', 'students', 'faculty']).default('students'),
});

router.post(
  '/faculty/announcements',
  requireRole(['faculty', 'admin']),
  async (req: AuthRequest, res: Response) => {
    const parsed = announcementSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Invalid announcement payload.' });
      return;
    }

    try {
      const [created] = await db
        .insert(announcements)
        .values({
          subjectId: parsed.data.subjectId ?? null,
          authorUserId: req.user!.id,
          title: parsed.data.title,
          body: parsed.data.body,
          audience: parsed.data.audience,
        })
        .returning();

      res.status(201).json({ announcement: created });
    } catch (error) {
      console.error('Publish announcement failed:', error);
      res.status(500).json({ error: 'Failed to publish announcement.' });
    }
  }
);

router.post(
  '/faculty/notes',
  requireRole(['faculty', 'admin']),
  (req, res, next) => {
    upload.single('file')(req, res, (err) => {
      if (err) {
        res.status(400).json({ error: err instanceof Error ? err.message : 'Upload failed.' });
        return;
      }
      next();
    });
  },
  async (req: AuthRequest, res: Response) => {
    const file = req.file;
    if (!file) {
      res.status(400).json({ error: 'Please attach a PDF note file.' });
      return;
    }

    const title = String(req.body?.title || file.originalname).trim().slice(0, 200);
    const subjectIdRaw = req.body?.subjectId ? Number(req.body.subjectId) : null;
    const subjectId = subjectIdRaw && Number.isInteger(subjectIdRaw) ? subjectIdRaw : null;

    try {
      const result = await ingestDocumentWithEmbeddings({
        userId: req.user!.id,
        subjectId,
        title,
        fileName: file.originalname,
        fileSizeBytes: file.size,
        scope: 'course_resource',
        buffer: file.buffer,
      });

      res.status(201).json(result);
    } catch (error) {
      console.error('Faculty notes upload failed:', error);
      res.status(500).json({ error: 'Failed to upload course notes.' });
    }
  }
);

// ========================
// ADMIN PANEL ENDPOINTS
// ========================
router.get('/admin/overview', requireRole(['admin']), async (_req: AuthRequest, res: Response) => {
  try {
    const [allUsers, allRoles, allSubjects, allDocs, allAnnouncements, recentActivity] =
      await Promise.all([
        db.select().from(users).orderBy(desc(users.createdAt)),
        db.select().from(roles),
        db.select().from(subjects).orderBy(subjects.code),
        db
          .select({
            id: documents.id,
            title: documents.title,
            fileName: documents.fileName,
            scope: documents.scope,
            pageCount: documents.pageCount,
            userId: documents.userId,
            createdAt: documents.createdAt,
          })
          .from(documents)
          .orderBy(desc(documents.createdAt))
          .limit(40),
        db.select().from(announcements).orderBy(desc(announcements.createdAt)).limit(30),
        db.select().from(activityLogs).orderBy(desc(activityLogs.createdAt)).limit(30),
      ]);

    const totalStudents = allUsers.filter((u) => u.roleName === 'student').length;
    const totalFaculty = allUsers.filter((u) => u.roleName === 'faculty').length;
    const totalAdmins = allUsers.filter((u) => u.roleName === 'admin').length;

    res.json({
      stats: {
        totalUsers: allUsers.length,
        totalStudents,
        totalFaculty,
        totalAdmins,
        totalDocuments: allDocs.length,
        totalSubjects: allSubjects.length,
      },
      users: allUsers,
      roles: allRoles,
      subjects: allSubjects,
      documents: allDocs,
      announcements: allAnnouncements,
      recentActivity,
    });
  } catch (error) {
    console.error('Admin overview failed:', error);
    res.status(500).json({ error: 'Failed to load administrator dashboard.' });
  }
});

const roleUpdateSchema = z.object({
  roleName: z.enum(['student', 'faculty', 'admin']),
});

router.patch(
  '/admin/users/:userId/role',
  requireRole(['admin']),
  async (req: AuthRequest, res: Response) => {
    const targetUserId = Number(req.params.userId);
    const parsed = roleUpdateSchema.safeParse(req.body);
    if (!Number.isInteger(targetUserId) || targetUserId <= 0 || !parsed.success) {
      res.status(400).json({ error: 'Invalid user role update request.' });
      return;
    }

    try {
      const [roleRow] = await db
        .select()
        .from(roles)
        .where(eq(roles.name, parsed.data.roleName));

      const [updated] = await db
        .update(users)
        .set({
          roleName: parsed.data.roleName,
          roleId: roleRow?.id ?? null,
          updatedAt: new Date(),
        })
        .where(eq(users.id, targetUserId))
        .returning();

      if (!updated) {
        res.status(404).json({ error: 'User not found.' });
        return;
      }

      await db.insert(activityLogs).values({
        userId: req.user!.id,
        actionType: 'role_updated',
        entityType: 'user',
        entityId: targetUserId,
        summary: `Updated role of ${updated.email} to ${parsed.data.roleName}`,
      });

      res.json({ user: updated });
    } catch (error) {
      console.error('Role update failed:', error);
      res.status(500).json({ error: 'Failed to update user role.' });
    }
  }
);

router.patch(
  '/admin/users/:userId/status',
  requireRole(['admin']),
  async (req: AuthRequest, res: Response) => {
    const targetUserId = Number(req.params.userId);
    const isActive = Boolean(req.body?.isActive);
    if (!Number.isInteger(targetUserId) || targetUserId <= 0) {
      res.status(400).json({ error: 'Invalid user ID.' });
      return;
    }
    if (targetUserId === req.user!.id && !isActive) {
      res.status(400).json({ error: 'You cannot deactivate your own administrator account.' });
      return;
    }

    try {
      const [updated] = await db
        .update(users)
        .set({ isActive, updatedAt: new Date() })
        .where(eq(users.id, targetUserId))
        .returning();
      res.json({ user: updated });
    } catch (error) {
      console.error('Status update failed:', error);
      res.status(500).json({ error: 'Failed to update user status.' });
    }
  }
);

const createSubjectSchema = z.object({
  code: z.string().trim().min(2).max(20),
  name: z.string().trim().min(2).max(120),
  semester: z.string().trim().min(1).max(40).default('Semester 6'),
  credits: z.number().int().min(1).max(10).default(4),
  difficulty: z.enum(['easy', 'medium', 'hard']).default('medium'),
  facultyUserId: z.number().int().positive().nullable().optional(),
  description: z.string().trim().max(400).optional().default(''),
});

router.post(
  '/admin/subjects',
  requireRole(['admin']),
  async (req: AuthRequest, res: Response) => {
    const parsed = createSubjectSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Invalid subject payload.' });
      return;
    }

    try {
      const [created] = await db
        .insert(subjects)
        .values({
          code: parsed.data.code.toUpperCase(),
          name: parsed.data.name,
          semester: parsed.data.semester,
          credits: parsed.data.credits,
          difficulty: parsed.data.difficulty,
          facultyUserId: parsed.data.facultyUserId ?? null,
          description: parsed.data.description,
        })
        .returning();

      res.status(201).json({ subject: created });
    } catch (error) {
      console.error('Create subject failed:', error);
      res.status(500).json({ error: 'Subject code may already exist or database failed.' });
    }
  }
);

router.delete(
  '/admin/announcements/:id',
  requireRole(['admin']),
  async (req: AuthRequest, res: Response) => {
    const id = Number(req.params.id);
    if (!Number.isInteger(id) || id <= 0) {
      res.status(400).json({ error: 'Invalid announcement ID.' });
      return;
    }
    try {
      await db.delete(announcements).where(eq(announcements.id, id));
      res.json({ ok: true });
    } catch (error) {
      console.error('Delete announcement failed:', error);
      res.status(500).json({ error: 'Failed to delete announcement.' });
    }
  }
);

export default router;
