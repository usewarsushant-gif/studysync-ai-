import type { NextFunction, Request, Response } from 'express';
import { eq } from 'drizzle-orm';
import { adminAuth } from '../../src/lib/firebase-admin.ts';
import { db } from '../../src/db/index.ts';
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
}

export interface AuthRequest extends Request {
  user?: DbUserContext;
}

let rolesBootstrapped = false;

async function ensureDefaultRoles(): Promise<Record<UserRole, number>> {
  const existing = await db.select().from(roles);
  const map: Partial<Record<UserRole, number>> = {};
  for (const r of existing) {
    if (r.name === 'student' || r.name === 'faculty' || r.name === 'admin') {
      map[r.name] = r.id;
    }
  }

  const defaults: Array<{ name: UserRole; description: string }> = [
    { name: 'student', description: 'Student learner with private RAG, quizzes, and planner access' },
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
  const authHeader = req.headers.authorization;
  if (!authHeader || !authHeader.startsWith('Bearer ')) {
    res.status(401).json({ error: 'Unauthorized: Missing Bearer token.' });
    return;
  }

  const token = authHeader.slice('Bearer '.length).trim();
  if (!token) {
    res.status(401).json({ error: 'Unauthorized: Empty token.' });
    return;
  }

  try {
    const decoded = await adminAuth.verifyIdToken(token);
    const uid = decoded.uid;
    const email = decoded.email ?? `${uid}@studysync.local`;
    const displayName = (decoded.name as string | undefined) || email.split('@')[0] || 'Student';

    const roleMap = rolesBootstrapped ? null : await ensureDefaultRoles();
    const existingRows = await db.select().from(users).where(eq(users.uid, uid));

    let dbUser = existingRows[0];
    if (!dbUser) {
      const allUsersCount = await db.select({ id: users.id }).from(users).limit(1);
      const initialRole: UserRole =
        email.toLowerCase() === 'usewarsushant@gmail.com' || allUsersCount.length === 0
          ? 'admin'
          : 'student';

      const rolesLookup = roleMap ?? (await ensureDefaultRoles());
      const inserted = await db
        .insert(users)
        .values({
          uid,
          email,
          displayName: displayName.slice(0, 100),
          roleId: rolesLookup[initialRole],
          roleName: initialRole,
        })
        .onConflictDoUpdate({
          target: users.uid,
          set: { email, updatedAt: new Date() },
        })
        .returning();
      dbUser = inserted[0];
    }

    if (!dbUser.isActive) {
      res.status(403).json({ error: 'Account is deactivated. Contact an administrator.' });
      return;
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
    };

    next();
  } catch (err) {
    console.error('Authentication error:', err);
    res.status(401).json({ error: 'Unauthorized: Invalid or expired token.' });
  }
}

export function requireRole(allowedRoles: UserRole[]) {
  return (req: AuthRequest, res: Response, next: NextFunction): void => {
    if (!req.user) {
      res.status(401).json({ error: 'Unauthorized.' });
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
