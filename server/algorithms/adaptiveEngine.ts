import { eq } from 'drizzle-orm';
import { db } from '../../src/db/index.ts';
import {
  quizAttempts,
  quizzes,
  studentSubjects,
  studyPlans,
  studySessions,
  subjects,
  tasks,
} from '../../src/db/schema.ts';

export interface SubjectAdaptiveMetric {
  subjectId: number;
  subjectCode: string;
  subjectName: string;
  difficulty: string;
  examDate: string;
  daysToExam: number | null;
  quizAttemptsCount: number;
  avgQuizScore: number;
  pendingTasks: number;
  completedTasks: number;
  studyHoursCompleted: number;
  priorityScore: number;
  priorityRank: number;
  tier: 'Critical Focus' | 'Needs Practice' | 'Proficient';
  zScore: number;
  weakTopics: string[];
  recommendation: string;
  scoreBreakdown: {
    quizDeficitContribution: number;
    difficultyContribution: number;
    taskLoadContribution: number;
    examUrgencyContribution: number;
  };
}

export interface AdaptiveAnalysisResult {
  formula: string;
  weights: {
    quizDeficit: number;
    difficulty: number;
    pendingTaskRatio: number;
    examProximity: number;
  };
  overallMeanScore: number;
  subjectRankings: SubjectAdaptiveMetric[];
  weakTopics: Array<{ subjectName: string; topic: string; percentage: number }>;
  recommendations: string[];
  revisionSuggestions: string[];
}

function difficultyToWeight(difficulty: string): number {
  switch (difficulty) {
    case 'hard':
      return 85;
    case 'easy':
      return 25;
    default:
      return 55;
  }
}

function computeDaysToExam(examDate: string): number | null {
  if (!examDate || !/^\d{4}-\d{2}-\d{2}$/.test(examDate)) return null;
  const now = new Date();
  now.setHours(0, 0, 0, 0);
  const target = new Date(`${examDate}T00:00:00`);
  return Math.round((target.getTime() - now.getTime()) / 86400000);
}

export async function computeAdaptiveAnalysis(userId: number): Promise<AdaptiveAnalysisResult> {
  const [enrolledRows, allSubjects, quizRows, attemptRows, taskRows, planRows] =
    await Promise.all([
      db.select().from(studentSubjects).where(eq(studentSubjects.userId, userId)),
      db.select().from(subjects),
      db.select().from(quizzes).where(eq(quizzes.userId, userId)),
      db.select().from(quizAttempts).where(eq(quizAttempts.userId, userId)),
      db.select().from(tasks).where(eq(tasks.userId, userId)),
      db.select().from(studyPlans).where(eq(studyPlans.userId, userId)),
    ]);

  const planIds = new Set(planRows.map((p) => p.id));
  const sessionRows =
    planIds.size > 0
      ? (await db.select().from(studySessions)).filter((s) => planIds.has(s.studyPlanId))
      : [];

  const subjectById = new Map(allSubjects.map((s) => [s.id, s]));
  const targetSubjects =
    enrolledRows.length > 0
      ? enrolledRows
          .map((e) => ({
            subject: subjectById.get(e.subjectId),
            examDate: e.examDate,
          }))
          .filter((x): x is { subject: NonNullable<typeof x.subject>; examDate: string } => Boolean(x.subject))
      : allSubjects.map((s) => ({ subject: s, examDate: '' }));

  const quizById = new Map(quizRows.map((q) => [q.id, q]));
  const completedAttempts = attemptRows.filter((a) => a.status === 'completed');

  const rawMetrics = targetSubjects.map(({ subject, examDate }) => {
    const subjAttempts = completedAttempts.filter((a) => {
      const qz = quizById.get(a.quizId);
      return qz && (qz.subjectId === subject.id || qz.subjectName === subject.name);
    });

    const avgQuizScore =
      subjAttempts.length > 0
        ? Math.round(
            subjAttempts.reduce((acc, a) => acc + Number(a.percentage || 0), 0) /
              subjAttempts.length
          )
        : 65; // neutral baseline prior to first quiz attempt

    const subjTasks = taskRows.filter(
      (t) => t.subjectId === subject.id || t.subjectName === subject.name
    );
    const pendingTasks = subjTasks.filter((t) => t.status === 'pending').length;
    const completedTasks = subjTasks.filter((t) => t.status === 'completed').length;
    const pendingTaskRatioPct =
      subjTasks.length > 0 ? Math.round((pendingTasks / subjTasks.length) * 100) : 0;

    const daysToExam = computeDaysToExam(examDate);
    const examUrgency =
      daysToExam === null
        ? 25
        : daysToExam <= 0
        ? 100
        : Math.max(10, Math.min(100, Math.round(100 - daysToExam * 4)));

    const diffWeight = difficultyToWeight(subject.difficulty);

    const quizDeficitContribution = Number((0.5 * (100 - avgQuizScore)).toFixed(1));
    const difficultyContribution = Number((0.25 * diffWeight).toFixed(1));
    const taskLoadContribution = Number((0.15 * pendingTaskRatioPct).toFixed(1));
    const examUrgencyContribution = Number((0.1 * examUrgency).toFixed(1));

    const priorityScore = Number(
      (
        quizDeficitContribution +
        difficultyContribution +
        taskLoadContribution +
        examUrgencyContribution
      ).toFixed(1)
    );

    const studyHoursCompleted = Number(
      sessionRows
        .filter(
          (s) =>
            s.completed &&
            (s.subjectId === subject.id || s.subjectName === subject.name)
        )
        .reduce((acc, s) => acc + (s.actualHours > 0 ? s.actualHours : s.durationHours), 0)
        .toFixed(1)
    );

    const weakTopics = subjAttempts
      .filter((a) => a.percentage < 70)
      .map((a) => quizById.get(a.quizId)?.topic)
      .filter((t): t is string => Boolean(t));

    const tier: SubjectAdaptiveMetric['tier'] =
      (subjAttempts.length > 0 && avgQuizScore < 55) || priorityScore >= 58
        ? 'Critical Focus'
        : priorityScore >= 42
        ? 'Needs Practice'
        : 'Proficient';

    const recommendation =
      tier === 'Critical Focus'
        ? `Allocate extra daily practice blocks to ${subject.name} and retake a medium-difficulty quiz on ${weakTopics[0] ?? 'core concepts'}.`
        : tier === 'Needs Practice'
        ? `Schedule 2 focused revision sessions for ${subject.name} and clear ${pendingTasks} pending task(s).`
        : `Maintain current mastery in ${subject.name} with brief weekly recall quizzes.`;

    return {
      subjectId: subject.id,
      subjectCode: subject.code,
      subjectName: subject.name,
      difficulty: subject.difficulty,
      examDate,
      daysToExam,
      quizAttemptsCount: subjAttempts.length,
      avgQuizScore,
      pendingTasks,
      completedTasks,
      studyHoursCompleted,
      priorityScore,
      priorityRank: 0,
      tier,
      zScore: 0,
      weakTopics,
      recommendation,
      scoreBreakdown: {
        quizDeficitContribution,
        difficultyContribution,
        taskLoadContribution,
        examUrgencyContribution,
      },
    };
  });

  // Compute mean & std-dev of avgQuizScore for statistical z-score comparison
  const scores = rawMetrics.map((m) => m.avgQuizScore);
  const mean =
    scores.length > 0 ? scores.reduce((a, b) => a + b, 0) / scores.length : 0;
  const variance =
    scores.length > 0
      ? scores.reduce((acc, s) => acc + Math.pow(s - mean, 2), 0) / scores.length
      : 0;
  const stdDev = Math.sqrt(variance);

  const ranked = rawMetrics
    .map((m) => ({
      ...m,
      zScore: stdDev > 0 ? Number(((m.avgQuizScore - mean) / stdDev).toFixed(2)) : 0,
    }))
    .sort((a, b) => b.priorityScore - a.priorityScore)
    .map((m, idx) => ({ ...m, priorityRank: idx + 1 }));

  const weakTopicEntries = completedAttempts
    .filter((a) => a.percentage < 70)
    .map((a) => {
      const qz = quizById.get(a.quizId);
      return {
        subjectName: qz?.subjectName ?? 'General',
        topic: qz?.topic ?? 'Topic Quiz',
        percentage: Math.round(a.percentage),
      };
    })
    .sort((a, b) => a.percentage - b.percentage);

  const recommendations = ranked.slice(0, 3).map((r) => r.recommendation);
  const revisionSuggestions =
    weakTopicEntries.length > 0
      ? weakTopicEntries
          .slice(0, 4)
          .map(
            (w) =>
              `Revise "${w.topic}" in ${w.subjectName} (recent score: ${w.percentage}%) using PDF revision notes and a 5-question practice quiz.`
          )
      : [
          'Complete at least one quiz per subject so the Adaptive Learning Engine can detect topic-level gaps.',
        ];

  return {
    formula:
      'PriorityScore = 0.50 × (100 - AvgQuizScore) + 0.25 × DifficultyWeight + 0.15 × PendingTaskRatio + 0.10 × ExamUrgency',
    weights: {
      quizDeficit: 0.5,
      difficulty: 0.25,
      pendingTaskRatio: 0.15,
      examProximity: 0.1,
    },
    overallMeanScore: Math.round(mean),
    subjectRankings: ranked,
    weakTopics: weakTopicEntries,
    recommendations,
    revisionSuggestions,
  };
}
