import { and, desc, eq } from 'drizzle-orm';
import { db } from '../../src/db/index.ts';
import {
  achievements,
  codingQuestions,
  examTopics,
  learningPoints,
  mockTestAttempts,
  notifications,
  quizAttempts,
  studentStreaks,
  tasks,
  users,
} from '../../src/db/schema.ts';

export interface BadgeDefinition {
  badgeKey: string;
  title: string;
  description: string;
  category: string;
  pointsBonus: number;
}

export const BADGE_CATALOG: BadgeDefinition[] = [
  {
    badgeKey: 'first_quiz',
    title: 'Quiz Initiated',
    description: 'Completed your first adaptive quiz attempt.',
    category: 'quizzes',
    pointsBonus: 25,
  },
  {
    badgeKey: 'quiz_ace',
    title: 'High-Precision Scholar',
    description: 'Scored 80% or higher on a quiz or mock exam.',
    category: 'quizzes',
    pointsBonus: 50,
  },
  {
    badgeKey: 'task_master',
    title: 'Deadline Finisher',
    description: 'Completed 3 or more academic tasks or assignments.',
    category: 'productivity',
    pointsBonus: 35,
  },
  {
    badgeKey: 'coder_sprint',
    title: 'Algorithm Builder',
    description: 'Completed 2 or more AI coding practice challenges.',
    category: 'coding',
    pointsBonus: 40,
  },
  {
    badgeKey: 'exam_strategist',
    title: 'Mock Exam Ready',
    description: 'Completed a timed subject mock test in Exam Preparation Mode.',
    category: 'exams',
    pointsBonus: 45,
  },
  {
    badgeKey: 'syllabus_tracker',
    title: 'Syllabus Finisher',
    description: 'Completed at least 5 syllabus topics in Exam Preparation Mode.',
    category: 'exams',
    pointsBonus: 35,
  },
  {
    badgeKey: 'streak_3_day',
    title: '3-Day Consistency',
    description: 'Maintained a verified 3-day active learning streak.',
    category: 'streaks',
    pointsBonus: 40,
  },
  {
    badgeKey: 'level_3',
    title: 'Level 3 Engineer',
    description: 'Reached 300+ total verified learning points.',
    category: 'milestone',
    pointsBonus: 50,
  },
];

function yesterdayIso(): string {
  const d = new Date();
  d.setDate(d.getDate() - 1);
  return d.toISOString().slice(0, 10);
}

export function computeLevelFromPoints(totalPoints: number): number {
  return Math.max(1, Math.floor(Math.max(0, totalPoints) / 150) + 1);
}

export async function ensureStreakRow(userId: number) {
  const [existing] = await db
    .select()
    .from(studentStreaks)
    .where(eq(studentStreaks.userId, userId));
  if (existing) return existing;

  const [created] = await db
    .insert(studentStreaks)
    .values({
      userId,
      currentStreak: 0,
      longestStreak: 0,
      lastActiveDate: '',
      weeklyGoalPoints: 250,
      totalPoints: 0,
      level: 1,
    })
    .onConflictDoNothing()
    .returning();

  if (created) return created;
  const [retry] = await db
    .select()
    .from(studentStreaks)
    .where(eq(studentStreaks.userId, userId));
  return retry;
}

export async function awardActivityPoints(params: {
  userId: number;
  points: number;
  eventType: string;
  referenceKey: string;
  description: string;
}): Promise<{ awarded: boolean; totalPoints: number; newlyUnlockedBadges: string[] }> {
  const safePoints = Math.max(1, Math.min(200, Math.round(params.points)));

  // Idempotency guard: prevent duplicate or fabricated point awards for the same referenceKey
  const inserted = await db
    .insert(learningPoints)
    .values({
      userId: params.userId,
      points: safePoints,
      eventType: params.eventType,
      referenceKey: params.referenceKey,
      description: params.description.slice(0, 240),
    })
    .onConflictDoNothing()
    .returning();

  const streakRow = await ensureStreakRow(params.userId);
  if (inserted.length === 0) {
    return {
      awarded: false,
      totalPoints: streakRow.totalPoints,
      newlyUnlockedBadges: [],
    };
  }

  const today = new Date().toISOString().slice(0, 10);
  const yest = yesterdayIso();
  let nextStreak = streakRow.currentStreak;
  if (streakRow.lastActiveDate === today) {
    nextStreak = Math.max(1, streakRow.currentStreak);
  } else if (streakRow.lastActiveDate === yest) {
    nextStreak = streakRow.currentStreak + 1;
  } else {
    nextStreak = 1;
  }
  const longestStreak = Math.max(streakRow.longestStreak, nextStreak);
  const newTotal = streakRow.totalPoints + safePoints;
  const newLevel = computeLevelFromPoints(newTotal);

  await db
    .update(studentStreaks)
    .set({
      currentStreak: nextStreak,
      longestStreak,
      lastActiveDate: today,
      totalPoints: newTotal,
      level: newLevel,
      updatedAt: new Date(),
    })
    .where(eq(studentStreaks.userId, params.userId));

  const newlyUnlockedBadges = await evaluateAndGrantBadges(params.userId, nextStreak, newTotal);
  return {
    awarded: true,
    totalPoints: newTotal + newlyUnlockedBadges.length * 0, // evaluateAndGrantBadges updates total if bonus awarded
    newlyUnlockedBadges,
  };
}

export async function evaluateAndGrantBadges(
  userId: number,
  currentStreak: number,
  currentTotalPoints: number
): Promise<string[]> {
  const [completedQuizzes, completedTasks, completedCoding, completedMocks, completedTopics, existingBadges] =
    await Promise.all([
      db
        .select({ percentage: quizAttempts.percentage })
        .from(quizAttempts)
        .where(and(eq(quizAttempts.userId, userId), eq(quizAttempts.status, 'completed'))),
      db
        .select({ id: tasks.id })
        .from(tasks)
        .where(and(eq(tasks.userId, userId), eq(tasks.status, 'completed'))),
      db
        .select({ id: codingQuestions.id })
        .from(codingQuestions)
        .where(and(eq(codingQuestions.userId, userId), eq(codingQuestions.completed, true))),
      db
        .select({ percentage: mockTestAttempts.percentage })
        .from(mockTestAttempts)
        .where(eq(mockTestAttempts.userId, userId)),
      db
        .select({ id: examTopics.id })
        .from(examTopics)
        .where(and(eq(examTopics.userId, userId), eq(examTopics.completed, true))),
      db
        .select({ badgeKey: achievements.badgeKey })
        .from(achievements)
        .where(eq(achievements.userId, userId)),
    ]);

  const owned = new Set(existingBadges.map((b) => b.badgeKey));
  const qualifies: Record<string, boolean> = {
    first_quiz: completedQuizzes.length >= 1,
    quiz_ace:
      completedQuizzes.some((q) => q.percentage >= 80) ||
      completedMocks.some((m) => m.percentage >= 80),
    task_master: completedTasks.length >= 3,
    coder_sprint: completedCoding.length >= 2,
    exam_strategist: completedMocks.length >= 1,
    syllabus_tracker: completedTopics.length >= 5,
    streak_3_day: currentStreak >= 3,
    level_3: currentTotalPoints >= 300,
  };

  const unlocked: string[] = [];
  let bonusAdded = 0;

  for (const def of BADGE_CATALOG) {
    if (!owned.has(def.badgeKey) && qualifies[def.badgeKey]) {
      const inserted = await db
        .insert(achievements)
        .values({
          userId,
          badgeKey: def.badgeKey,
          title: def.title,
          description: def.description,
          category: def.category,
          pointsBonus: def.pointsBonus,
        })
        .onConflictDoNothing()
        .returning();

      if (inserted.length > 0) {
        unlocked.push(def.title);
        bonusAdded += def.pointsBonus;

        await db
          .insert(learningPoints)
          .values({
            userId,
            points: def.pointsBonus,
            eventType: 'milestone_bonus',
            referenceKey: `badge_${def.badgeKey}`,
            description: `Achievement unlocked: ${def.title}`,
          })
          .onConflictDoNothing();

        await db.insert(notifications).values({
          userId,
          category: 'system',
          title: `Achievement Unlocked: ${def.title}`,
          message: `${def.description} (+${def.pointsBonus} learning points awarded)`,
          isRead: false,
        });
      }
    }
  }

  if (bonusAdded > 0) {
    const streakRow = await ensureStreakRow(userId);
    const updatedTotal = streakRow.totalPoints + bonusAdded;
    await db
      .update(studentStreaks)
      .set({
        totalPoints: updatedTotal,
        level: computeLevelFromPoints(updatedTotal),
        updatedAt: new Date(),
      })
      .where(eq(studentStreaks.userId, userId));
  }

  return unlocked;
}

export async function getGamificationOverviewForUser(userId: number) {
  const streak = await ensureStreakRow(userId);
  const [pointLogs, earnedBadges, leaderRows] = await Promise.all([
    db
      .select()
      .from(learningPoints)
      .where(eq(learningPoints.userId, userId))
      .orderBy(desc(learningPoints.createdAt))
      .limit(30),
    db
      .select()
      .from(achievements)
      .where(eq(achievements.userId, userId))
      .orderBy(desc(achievements.earnedAt)),
    db
      .select({
        userId: studentStreaks.userId,
        displayName: users.displayName,
        branch: users.branch,
        totalPoints: studentStreaks.totalPoints,
        level: studentStreaks.level,
        currentStreak: studentStreaks.currentStreak,
      })
      .from(studentStreaks)
      .innerJoin(users, eq(studentStreaks.userId, users.id))
      .where(eq(users.isActive, true))
      .orderBy(desc(studentStreaks.totalPoints))
      .limit(10),
  ]);

  const sevenDaysAgo = new Date(Date.now() - 7 * 86400_000);
  const weeklyPoints = pointLogs
    .filter((p) => new Date(p.createdAt) >= sevenDaysAgo)
    .reduce((acc, p) => acc + p.points, 0);

  const earnedMap = new Map(earnedBadges.map((b) => [b.badgeKey, b]));
  const badges = BADGE_CATALOG.map((def) => {
    const earned = earnedMap.get(def.badgeKey);
    return {
      ...def,
      unlocked: Boolean(earned),
      earnedAt: earned?.earnedAt ?? null,
    };
  });

  const nextLevelThreshold = streak.level * 150;
  const prevLevelThreshold = (streak.level - 1) * 150;
  const levelProgressPct = Math.min(
    100,
    Math.max(
      0,
      Math.round(
        ((streak.totalPoints - prevLevelThreshold) /
          Math.max(1, nextLevelThreshold - prevLevelThreshold)) *
          100
      )
    )
  );

  return {
    streak: {
      ...streak,
      weeklyPoints,
      nextLevelThreshold,
      levelProgressPct,
    },
    pointHistory: pointLogs,
    badges,
    leaderboard: leaderRows,
  };
}
