import type { NextFunction, Request, Response } from 'express';
import { eq } from 'drizzle-orm';
import { db, isDatabaseConfigured } from '../../src/db/index.ts';
import { roles, users } from '../../src/db/schema.ts';

export type UserRole = 'student' | 'faculty' | 'admin';

export interface DbUserContext {
  id: number;
  uid: string;
  email: string;
  displayName: string;
  roleName: UserRole;
  branch: string;
  semester: string;
  college: string;
  dailyStudyGoalHours: number;
  isActive: boolean;
  seededDemo: boolean;
  createdAt?: string;
}

export interface AuthRequest extends Request {
  user?: DbUserContext;
}

const GUEST_ID_REGEX = /^[a-zA-Z0-9_-]{8,64}$/;
export const DEFAULT_GUEST_UID = 'guest_workspace_default';

let rolesBootstrapped = false;

export function buildFallbackGuestUser(guestUid: string): DbUserContext {
  return {
    id: 0,
    uid: guestUid,
    email: `${guestUid}@studysync.local`,
    displayName: 'Guest Student',
    roleName: 'student',
    branch: 'B.Tech CSE (Data Science)',
    semester: 'Semester 6',
    college: 'StudySync Guest Workspace',
    dailyStudyGoalHours: 4,
    isActive: true,
    seededDemo: false,
  };
}

export function resolveGuestUidFromHeader(rawHeader: string | string[] | undefined): string {
  const candidate = Array.isArray(rawHeader) ? rawHeader[0] : rawHeader;
  const trimmed = typeof candidate === 'string' ? candidate.trim() : '';
  if (GUEST_ID_REGEX.test(trimmed)) {
    return trimmed;
  }
  return DEFAULT_GUEST_UID;
}

async function ensureDefaultRoles(): Promise<Record<UserRole, number>> {
  const existing = await db.select().from(roles);
  const map: Partial<Record<UserRole, number>> = {};
  for (const r of existing) {
    if (r.name === 'student' || r.name === 'faculty' || r.name === 'admin') {
      map[r.name] = r.id;
    }
  }

  const defaults: Array<{ name: UserRole; description: string }> = [
    { name: 'student', description: 'Student learner with RAG, quizzes, and planner access' },
    { name: 'faculty', description: 'Faculty instructor managing assigned subjects, notes, and assignments' },
    { name: 'admin', description: 'Platform administrator managing users, roles, and subjects' },
  ];

  for (const d of defaults) {
    if (!map[d.name]) {
      const inserted = await db
        .insert(roles)
        .values({ name: d.name, description: d.description })
        .onConflictDoNothing()
        .returning();
      if (inserted[0]) {
        map[d.name] = inserted[0].id;
      } else {
        const refetch = await db.select().from(roles).where(eq(roles.name, d.name));
        if (refetch[0]) map[d.name] = refetch[0].id;
      }
    }
  }

  rolesBootstrapped = true;
  return map as Record<UserRole, number>;
}

export async function requireAuth(
  req: AuthRequest,
  res: Response,
  next: NextFunction
): Promise<void> {
  const guestUid = resolveGuestUidFromHeader(req.headers['x-guest-id']);

  if (!isDatabaseConfigured()) {
    if (req.method === 'GET') {
      req.user = buildFallbackGuestUser(guestUid);
      next();
      return;
    }
    res.status(503).json({
      error: 'Database is not configured. Set DATABASE_URL or SQL_HOST to save changes.',
    });
    return;
  }

  try {
    const roleMap = rolesBootstrapped ? null : await ensureDefaultRoles();
    const existingRows = await db.select().from(users).where(eq(users.uid, guestUid));

    let dbUser = existingRows[0];
    if (!dbUser) {
      const rolesLookup = roleMap ?? (await ensureDefaultRoles());
      const inserted = await db
        .insert(users)
        .values({
          uid: guestUid,
          email: `${guestUid}@studysync.local`,
          displayName: 'Guest Student',
          roleId: rolesLookup.student,
          roleName: 'student',
          branch: 'B.Tech CSE (Data Science)',
          semester: 'Semester 6',
          college: 'StudySync Guest Workspace',
        })
        .onConflictDoUpdate({
          target: users.uid,
          set: { updatedAt: new Date() },
        })
        .returning();
      dbUser = inserted[0];
    }

    req.user = {
      id: dbUser.id,
      uid: dbUser.uid,
      email: dbUser.email,
      displayName: dbUser.displayName,
      roleName: (dbUser.roleName as UserRole) || 'student',
      branch: dbUser.branch,
      semester: dbUser.semester,
      college: dbUser.college,
      dailyStudyGoalHours: dbUser.dailyStudyGoalHours,
      isActive: dbUser.isActive,
      seededDemo: dbUser.seededDemo,
      createdAt: dbUser.createdAt?.toISOString?.() ?? undefined,
    };

    next();
  } catch (err) {
    console.error('Guest workspace resolution error:', err);
    if (req.method === 'GET') {
      req.user = buildFallbackGuestUser(guestUid);
      next();
      return;
    }
    res.status(500).json({ error: 'Failed to initialize guest academic workspace.' });
  }
}

export function requireRole(allowedRoles: UserRole[]) {
  return (req: AuthRequest, res: Response, next: NextFunction): void => {
    if (!req.user) {
      res.status(401).json({ error: 'Workspace context missing.' });
      return;
    }
    if (!allowedRoles.includes(req.user.roleName)) {
      res.status(403).json({
        error: `Forbidden: Requires ${allowedRoles.join(' or ')} privileges.`,
      });
      return;
    }
    next();
  };
}
