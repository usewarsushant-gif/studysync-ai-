import { execFile } from 'node:child_process';
import path from 'node:path';
import { promisify } from 'node:util';
import { Type } from '@google/genai';
import { and, desc, eq, inArray } from 'drizzle-orm';
import { db } from '../../src/db/index.ts';
import {
  activityLogs,
  automationPreferences,
  examSyllabi,
  examTopics,
  learningAnalysisHistory,
  learningCoachConversations,
  learningCoachMessages,
  learningInsights,
  learningProgressSnapshots,
  learningRecommendations,
  learningRoadmaps,
  mockTestAttempts,
  mockTests,
  quizAttempts,
  quizQuestions,
  quizResponses,
  quizzes,
  revisionSessions,
  roadmapTopics,
  studentLearningProfiles,
  studentStreaks,
  studentSubjects,
  studyPlans,
  studySessions,
  subjects,
  tasks,
  users,
} from '../../src/db/schema.ts';
import { topicPerformance } from '../../src/db/schema.ts';
import { weeklyLearningReports } from '../../src/db/schema.ts';
import { generateStructuredContent, parseGeminiJson } from './geminiClient.ts';

const execFileAsync = promisify(execFile);

const PYTHON_ANALYZER_PATH = path.resolve(
  process.cwd(),
  'server',
  'python',
  'learning_twin_analyzer.py'
);

export interface ScoringWeights {
  quizAccuracy: number;
  recentPerformance: number;
  revisionPerformance: number;
  topicCompletion: number;
}

export const DEFAULT_SCORING_WEIGHTS: ScoringWeights = {
  quizAccuracy: 0.5,
  recentPerformance: 0.25,
  revisionPerformance: 0.15,
  topicCompletion: 0.1,
};

export interface TopicAttemptInput {
  percentage: number;
  correctAnswers: number;
  totalQuestions: number;
  timestamp: string;
  repeatedMistakesOnSameQuestions?: number;
}

export interface TopicTelemetryInput {
  subjectId: number | null;
  subjectName: string;
  topicName: string;
  attempts: TopicAttemptInput[];
  revisionScores: Array<{ score: number; completedAt: string }>;
  topicCompletionPct: number;
  repeatedMistakeCount: number;
  lastPracticedAt: string | null;
}

export interface StudyMetricsInput {
  totalStudyHours: number;
  activeDaysLast14: number;
  completedSessionsCount: number;
  totalSessionsCount: number;
  completedTasksCount: number;
  totalTasksCount: number;
  currentStreak: number;
}

export interface AnalyzerPayload {
  userId: number;
  weakThreshold: number;
  weights: ScoringWeights;
  topics: TopicTelemetryInput[];
  studyMetrics: StudyMetricsInput;
}

export interface AnalyzedTopicOutput {
  subjectId: number | null;
  subjectName: string;
  topicName: string;
  attemptsCount: number;
  correctAnswers: number;
  totalQuestionsAnswered: number;
  repeatedMistakeCount: number;
  quizAccuracy: number;
  recentPerformance: number;
  revisionPerformance: number;
  topicCompletionPct: number;
  masteryScore: number;
  classification: 'Strong' | 'Good' | 'Developing' | 'Needs Improvement' | 'Not Started';
  classificationReason: string;
  revisionPriority: number;
  improvementTrend: 'improving' | 'stable' | 'declining' | 'insufficient_data';
  trendSlope: number;
  practiceRequirement: 'high' | 'medium' | 'low' | 'standard';
  lastPracticedAt: string | null;
}

export interface AnalyzerResult {
  hasActivityData: boolean;
  overallProgressScore: number;
  academicPerformanceScore: number;
  learningConsistencyScore: number;
  totalStudyHours: number;
  completedTopicsCount: number;
  inProgressTopicsCount: number;
  revisionTopicsCount: number;
  notStartedTopicsCount: number;
  totalQuizzesAttempted: number;
  avgQuizAccuracy: number;
  strongSubjects: Array<{ subjectName: string; score: number; topicsCount: number }>;
  weakSubjects: Array<{ subjectName: string; score: number; reason: string }>;
  weights: ScoringWeights;
  analysisMetadata: {
    engineMode: string;
    minimumQuizEvidenceMet: boolean;
    sklearnUsed: boolean;
    dataPointsAnalyzed: number;
  };
  topics: AnalyzedTopicOutput[];
}

function clamp(value: number, low = 0, high = 100): number {
  return Math.max(low, Math.min(high, value));
}

export function normalizeWeights(raw?: Partial<ScoringWeights> | null): ScoringWeights {
  if (!raw) return { ...DEFAULT_SCORING_WEIGHTS };
  const qa = typeof raw.quizAccuracy === 'number' && raw.quizAccuracy >= 0 ? raw.quizAccuracy : DEFAULT_SCORING_WEIGHTS.quizAccuracy;
  const rp = typeof raw.recentPerformance === 'number' && raw.recentPerformance >= 0 ? raw.recentPerformance : DEFAULT_SCORING_WEIGHTS.recentPerformance;
  const rev = typeof raw.revisionPerformance === 'number' && raw.revisionPerformance >= 0 ? raw.revisionPerformance : DEFAULT_SCORING_WEIGHTS.revisionPerformance;
  const tc = typeof raw.topicCompletion === 'number' && raw.topicCompletion >= 0 ? raw.topicCompletion : DEFAULT_SCORING_WEIGHTS.topicCompletion;
  const total = qa + rp + rev + tc;
  if (total <= 0) return { ...DEFAULT_SCORING_WEIGHTS };
  return {
    quizAccuracy: Number((qa / total).toFixed(4)),
    recentPerformance: Number((rp / total).toFixed(4)),
    revisionPerformance: Number((rev / total).toFixed(4)),
    topicCompletion: Number((tc / total).toFixed(4)),
  };
}

function computeLinearTrendTs(scores: number[]): {
  trend: AnalyzedTopicOutput['improvementTrend'];
  slope: number;
} {
  const n = scores.length;
  if (n < 2) return { trend: 'insufficient_data', slope: 0 };
  const meanX = (n - 1) / 2;
  const meanY = scores.reduce((a, b) => a + b, 0) / n;
  let num = 0;
  let den = 0;
  for (let i = 0; i < n; i++) {
    num += (i - meanX) * (scores[i] - meanY);
    den += (i - meanX) ** 2;
  }
  const slope = Number((den > 0 ? num / den : 0).toFixed(2));
  const trend: AnalyzedTopicOutput['improvementTrend'] =
    slope >= 3 ? 'improving' : slope <= -3 ? 'declining' : 'stable';
  return { trend, slope };
}

export function analyzeStudentDeterministicTs(payload: AnalyzerPayload): AnalyzerResult {
  const weights = normalizeWeights(payload.weights);
  const weakThreshold = clamp(Number(payload.weakThreshold || 60), 20, 90);

  const topics: AnalyzedTopicOutput[] = payload.topics.map((topic) => {
    const attempts = topic.attempts ?? [];
    const revisions = topic.revisionScores ?? [];
    const attemptsCount = attempts.length;
    const totalQuestionsAnswered = attempts.reduce((acc, a) => acc + Math.max(0, a.totalQuestions || 0), 0);
    const correctAnswers = attempts.reduce((acc, a) => acc + Math.max(0, a.correctAnswers || 0), 0);
    const pcts = attempts.map((a) => clamp(Number(a.percentage || 0)));
    const revPcts = revisions.map((r) => clamp(Number(r.score || 0)));
    const topicCompletionPct = Number(clamp(Number(topic.topicCompletionPct || 0)).toFixed(1));
    const repeatedMistakeCount = Math.max(0, Math.round(topic.repeatedMistakeCount || 0));

    const quizAccuracy =
      attemptsCount > 0 ? Number((pcts.reduce((a, b) => a + b, 0) / attemptsCount).toFixed(1)) : 0;
    const recentSlice = attemptsCount >= 2 ? pcts.slice(-2) : pcts;
    const recentPerformance =
      attemptsCount > 0
        ? Number((recentSlice.reduce((a, b) => a + b, 0) / recentSlice.length).toFixed(1))
        : topicCompletionPct > 0
        ? topicCompletionPct
        : 0;
    const hasRevisionData = revPcts.length > 0;
    const revisionPerformance = hasRevisionData
      ? Number((revPcts.reduce((a, b) => a + b, 0) / revPcts.length).toFixed(1))
      : attemptsCount > 0
      ? quizAccuracy
      : topicCompletionPct > 0
      ? topicCompletionPct
      : 0;

    const masteryScore = Number(
      clamp(
        weights.quizAccuracy * quizAccuracy +
          weights.recentPerformance * recentPerformance +
          weights.revisionPerformance * revisionPerformance +
          weights.topicCompletion * topicCompletionPct
      ).toFixed(1)
    );

    const { trend, slope } = computeLinearTrendTs(pcts);

    let classification: AnalyzedTopicOutput['classification'] = 'Not Started';
    let classificationReason = '';
    let revisionPriority = 15;
    let practiceRequirement: AnalyzedTopicOutput['practiceRequirement'] = 'standard';

    if (attemptsCount === 0 && topicCompletionPct <= 0 && !hasRevisionData) {
      classification = 'Not Started';
      classificationReason =
        'No quiz attempts, revision sessions, or syllabus progress recorded yet for this topic.';
      revisionPriority = 15;
      practiceRequirement = 'standard';
    } else if (attemptsCount === 0) {
      classification = masteryScore >= 75 ? 'Good' : 'Developing';
      classificationReason = `Syllabus/study completion is ${topicCompletionPct}% with 0 quiz attempts yet; complete at least 2 quizzes to verify topic mastery.`;
      revisionPriority = Number(clamp(65 - masteryScore * 0.4, 15, 70).toFixed(1));
      practiceRequirement = 'medium';
    } else if (attemptsCount === 1) {
      if (masteryScore >= 80 && quizAccuracy >= 80) {
        classification = 'Good';
        classificationReason = `Single quiz attempt scored ${quizAccuracy}%. Classified as 'Good' while awaiting a second attempt to confirm sustained 'Strong' mastery.`;
        revisionPriority = 25;
        practiceRequirement = 'low';
      } else {
        classification = 'Developing';
        classificationReason = `Only 1 quiz attempt recorded (${quizAccuracy}% accuracy). Minimum-evidence guard keeps this topic in 'Developing' until a follow-up attempt or repeated mistakes confirm a gap.`;
        revisionPriority = Number(
          clamp(45 + Math.max(0, weakThreshold - quizAccuracy) * 0.6, 25, 75).toFixed(1)
        );
        practiceRequirement = 'medium';
      }
    } else {
      const hasRepeatedMistakes = repeatedMistakeCount >= 2;
      if (masteryScore < weakThreshold || (quizAccuracy < weakThreshold && hasRepeatedMistakes)) {
        classification = 'Needs Improvement';
        practiceRequirement = 'high';
        const parts = [
          `Mastery is ${masteryScore}% across ${attemptsCount} attempts (threshold ${weakThreshold}%)`,
        ];
        if (hasRepeatedMistakes) parts.push(`${repeatedMistakeCount} repeated mistakes recorded`);
        if (trend === 'declining') parts.push(`recent score trend is declining (slope ${slope})`);
        classificationReason = `${parts.join('; ')}.`;
      } else if (masteryScore >= 85 && repeatedMistakeCount === 0 && trend !== 'declining') {
        classification = 'Strong';
        practiceRequirement = 'low';
        classificationReason = `Consistent high mastery (${masteryScore}%) across ${attemptsCount} attempts with 0 repeated mistakes and ${trend.replace('_', ' ')} trend.`;
      } else if (masteryScore >= 70) {
        classification = 'Good';
        practiceRequirement = hasRepeatedMistakes ? 'medium' : 'standard';
        classificationReason = `Solid performance (${masteryScore}% mastery across ${attemptsCount} attempts).`;
      } else {
        classification = 'Developing';
        practiceRequirement = 'medium';
        classificationReason = `Moderate mastery (${masteryScore}% across ${attemptsCount} attempts, recent ${recentPerformance}%). Targeted practice will consolidate understanding.`;
      }
      revisionPriority = Number(
        clamp(
          (100 - masteryScore) * 0.72 +
            Math.min(20, repeatedMistakeCount * 5) +
            (trend === 'declining' ? 12 : 0) +
            (quizAccuracy < weakThreshold ? 8 : 0),
          5,
          100
        ).toFixed(1)
      );
    }

    return {
      subjectId: topic.subjectId,
      subjectName: topic.subjectName,
      topicName: topic.topicName,
      attemptsCount,
      correctAnswers,
      totalQuestionsAnswered,
      repeatedMistakeCount,
      quizAccuracy,
      recentPerformance,
      revisionPerformance,
      topicCompletionPct,
      masteryScore,
      classification,
      classificationReason,
      revisionPriority,
      improvementTrend: trend,
      trendSlope: slope,
      practiceRequirement,
      lastPracticedAt: topic.lastPracticedAt,
    };
  });

  topics.sort((a, b) => b.revisionPriority - a.revisionPriority || a.masteryScore - b.masteryScore);

  const activeTopics = topics.filter((t) => t.classification !== 'Not Started');
  const attemptedTopics = topics.filter((t) => t.attemptsCount > 0);
  const completedTopicsCount = topics.filter(
    (t) => t.classification === 'Strong' || t.classification === 'Good' || t.topicCompletionPct >= 100
  ).length;
  const inProgressTopicsCount = topics.filter((t) => t.classification === 'Developing').length;
  const revisionTopicsCount = topics.filter((t) => t.classification === 'Needs Improvement').length;
  const notStartedTopicsCount = topics.filter((t) => t.classification === 'Not Started').length;

  const totalQuizzesAttempted = topics.reduce((a, t) => a + t.attemptsCount, 0);
  const totalQuestionsAnswered = topics.reduce((a, t) => a + t.totalQuestionsAnswered, 0);
  const totalCorrect = topics.reduce((a, t) => a + t.correctAnswers, 0);
  const avgQuizAccuracy =
    totalQuestionsAnswered > 0
      ? Number(((totalCorrect / totalQuestionsAnswered) * 100).toFixed(1))
      : attemptedTopics.length > 0
      ? Number((attemptedTopics.reduce((a, t) => a + t.quizAccuracy, 0) / attemptedTopics.length).toFixed(1))
      : 0;

  const academicPerformanceScore =
    activeTopics.length > 0
      ? Number((activeTopics.reduce((a, t) => a + t.masteryScore, 0) / activeTopics.length).toFixed(1))
      : 0;

  const m = payload.studyMetrics;
  const totalStudyHours = Number(Math.max(0, m.totalStudyHours || 0).toFixed(1));
  let learningConsistencyScore = 0;
  if (
    m.activeDaysLast14 > 0 ||
    m.completedSessionsCount > 0 ||
    m.completedTasksCount > 0 ||
    m.currentStreak > 0 ||
    totalStudyHours > 0
  ) {
    const dayScore = clamp((m.activeDaysLast14 / 10) * 100);
    const sessionRate =
      m.totalSessionsCount > 0
        ? (m.completedSessionsCount / m.totalSessionsCount) * 100
        : m.activeDaysLast14 > 0
        ? 50
        : 0;
    const taskRate =
      m.totalTasksCount > 0
        ? (m.completedTasksCount / m.totalTasksCount) * 100
        : m.completedSessionsCount > 0
        ? 50
        : 0;
    const streakScore = clamp((m.currentStreak / 14) * 100);
    learningConsistencyScore = Number(
      clamp(0.45 * dayScore + 0.3 * sessionRate + 0.15 * taskRate + 0.1 * streakScore).toFixed(1)
    );
  }

  const syllabusCompletionPct =
    topics.length > 0
      ? Number((topics.reduce((a, t) => a + t.topicCompletionPct, 0) / topics.length).toFixed(1))
      : 0;

  const hasActivityData =
    totalQuizzesAttempted > 0 ||
    totalStudyHours > 0 ||
    activeTopics.length > 0 ||
    learningConsistencyScore > 0;

  const overallProgressScore = hasActivityData
    ? Number(
        clamp(
          0.55 * academicPerformanceScore +
            0.25 * learningConsistencyScore +
            0.2 * syllabusCompletionPct
        ).toFixed(1)
      )
    : 0;

  const subjectMap = new Map<string, AnalyzedTopicOutput[]>();
  for (const t of topics) {
    const arr = subjectMap.get(t.subjectName) ?? [];
    arr.push(t);
    subjectMap.set(t.subjectName, arr);
  }

  const strongSubjects: Array<{ subjectName: string; score: number; topicsCount: number }> = [];
  const weakSubjects: Array<{ subjectName: string; score: number; reason: string }> = [];

  for (const [subjectName, items] of subjectMap.entries()) {
    const started = items.filter((i) => i.classification !== 'Not Started');
    if (started.length === 0) continue;
    const avg = Number((started.reduce((a, i) => a + i.masteryScore, 0) / started.length).toFixed(1));
    const weakItems = started.filter((i) => i.classification === 'Needs Improvement');
    const multiAttemptItems = started.filter((i) => i.attemptsCount >= 2);
    if (avg >= 75 && weakItems.length === 0) {
      strongSubjects.push({ subjectName, score: avg, topicsCount: started.length });
    } else if (weakItems.length > 0 || (avg < weakThreshold && multiAttemptItems.length > 0)) {
      weakSubjects.push({
        subjectName,
        score: avg,
        reason:
          weakItems.length > 0
            ? `Average mastery ${avg}% with weak topic(s): ${weakItems
                .slice(0, 3)
                .map((w) => w.topicName)
                .join(', ')}.`
            : `Average mastery ${avg}% across multiple attempted topics (below ${weakThreshold}%).`,
      });
    }
  }

  strongSubjects.sort((a, b) => b.score - a.score);
  weakSubjects.sort((a, b) => a.score - b.score);

  return {
    hasActivityData,
    overallProgressScore,
    academicPerformanceScore,
    learningConsistencyScore,
    totalStudyHours,
    completedTopicsCount,
    inProgressTopicsCount,
    revisionTopicsCount,
    notStartedTopicsCount,
    totalQuizzesAttempted,
    avgQuizAccuracy,
    strongSubjects,
    weakSubjects,
    weights,
    analysisMetadata: {
      engineMode: 'weighted_statistical_ts_fallback',
      minimumQuizEvidenceMet: topics.some((t) => t.attemptsCount >= 2),
      sklearnUsed: false,
      dataPointsAnalyzed: totalQuizzesAttempted + topics.length,
    },
    topics,
  };
}

export async function runPythonAnalyzer(payload: AnalyzerPayload): Promise<AnalyzerResult> {
  return new Promise((resolve) => {
    const child = execFile(
      'python3',
      [PYTHON_ANALYZER_PATH],
      {
        timeout: 8000,
        maxBuffer: 2 * 1024 * 1024,
        shell: false,
      },
      (error, stdout) => {
        if (error || !stdout?.trim()) {
          if (error) {
            console.warn('Python analyzer fallback activated:', error.message);
          }
          resolve(analyzeStudentDeterministicTs(payload));
          return;
        }
        try {
          const parsed = JSON.parse(stdout) as AnalyzerResult & { error?: string };
          if (parsed.error || !Array.isArray(parsed.topics)) {
            resolve(analyzeStudentDeterministicTs(payload));
            return;
          }
          resolve(parsed);
        } catch {
          resolve(analyzeStudentDeterministicTs(payload));
        }
      }
    );

    if (child.stdin) {
      child.stdin.write(JSON.stringify(payload));
      child.stdin.end();
    }
  });
}

function topicKey(subjectName: string, topicName: string): string {
  return `${subjectName.trim().toLowerCase()}::${topicName.trim().toLowerCase()}`;
}

export async function collectStudentTelemetry(
  userId: number,
  customWeights?: Partial<ScoringWeights> | null,
  overrideThreshold?: number | null
): Promise<AnalyzerPayload> {
  const [
    allSubjects,
    enrolledRows,
    quizRows,
    attemptRows,
    mockTestRows,
    mockAttemptRows,
    planRows,
    taskRows,
    syllabusRows,
    topicRows,
    revisionRows,
    activityRows,
    streakRows,
    prefRows,
    existingProfiles,
  ] = await Promise.all([
    db.select().from(subjects),
    db.select().from(studentSubjects).where(eq(studentSubjects.userId, userId)),
    db.select().from(quizzes).where(eq(quizzes.userId, userId)),
    db.select().from(quizAttempts).where(eq(quizAttempts.userId, userId)),
    db.select().from(mockTests).where(eq(mockTests.userId, userId)),
    db.select().from(mockTestAttempts).where(eq(mockTestAttempts.userId, userId)),
    db.select().from(studyPlans).where(eq(studyPlans.userId, userId)),
    db.select().from(tasks).where(eq(tasks.userId, userId)),
    db.select().from(examSyllabi).where(eq(examSyllabi.userId, userId)),
    db.select().from(examTopics).where(eq(examTopics.userId, userId)),
    db.select().from(revisionSessions).where(eq(revisionSessions.userId, userId)),
    db.select().from(activityLogs).where(eq(activityLogs.userId, userId)),
    db.select().from(studentStreaks).where(eq(studentStreaks.userId, userId)),
    db.select().from(automationPreferences).where(eq(automationPreferences.userId, userId)),
    db.select().from(studentLearningProfiles).where(eq(studentLearningProfiles.userId, userId)),
  ]);

  const planIds = planRows.map((p) => p.id);
  const sessionRows =
    planIds.length > 0
      ? await db.select().from(studySessions).where(inArray(studySessions.studyPlanId, planIds))
      : [];

  const completedQuizAttempts = attemptRows
    .filter((a) => a.status === 'completed')
    .sort((a, b) => new Date(a.completedAt ?? a.startedAt).getTime() - new Date(b.completedAt ?? b.startedAt).getTime());

  const completedAttemptIds = completedQuizAttempts.map((a) => a.id);
  const quizIds = quizRows.map((q) => q.id);

  const [questionRows, responseRows] = await Promise.all([
    quizIds.length > 0
      ? db.select().from(quizQuestions).where(inArray(quizQuestions.quizId, quizIds))
      : Promise.resolve([]),
    completedAttemptIds.length > 0
      ? db.select().from(quizResponses).where(inArray(quizResponses.attemptId, completedAttemptIds))
      : Promise.resolve([]),
  ]);

  const subjectByName = new Map(allSubjects.map((s) => [s.name.toLowerCase(), s]));
  const subjectById = new Map(allSubjects.map((s) => [s.id, s]));
  const quizById = new Map(quizRows.map((q) => [q.id, q]));
  const questionById = new Map(questionRows.map((q) => [q.id, q]));
  const syllabusById = new Map(syllabusRows.map((s) => [s.id, s]));
  const mockById = new Map(mockTestRows.map((m) => [m.id, m]));

  const topicMap = new Map<string, TopicTelemetryInput>();

  const ensureTopic = (subjectName: string, topicName: string, subjectId: number | null = null) => {
    const cleanSubj = subjectName.trim() || 'General';
    const cleanTopic = topicName.trim() || 'General Concepts';
    const key = topicKey(cleanSubj, cleanTopic);
    let entry = topicMap.get(key);
    if (!entry) {
      const matchedSubj = subjectByName.get(cleanSubj.toLowerCase());
      entry = {
        subjectId: subjectId ?? matchedSubj?.id ?? null,
        subjectName: matchedSubj?.name ?? cleanSubj,
        topicName: cleanTopic,
        attempts: [],
        revisionScores: [],
        topicCompletionPct: 0,
        repeatedMistakeCount: 0,
        lastPracticedAt: null,
      };
      topicMap.set(key, entry);
    }
    return entry;
  };

  // Track wrong question texts per topic to detect repeated mistakes across attempts
  const wrongQuestionCounts = new Map<string, Map<string, number>>();

  const responsesByAttempt = new Map<number, typeof responseRows>();
  for (const r of responseRows) {
    const list = responsesByAttempt.get(r.attemptId) ?? [];
    list.push(r);
    responsesByAttempt.set(r.attemptId, list);
  }

  for (const attempt of completedQuizAttempts) {
    const qz = quizById.get(attempt.quizId);
    if (!qz) continue;
    const entry = ensureTopic(qz.subjectName, qz.topic, qz.subjectId);
    const ts = new Date(attempt.completedAt ?? attempt.startedAt).toISOString();
    entry.attempts.push({
      percentage: Number(attempt.percentage || 0),
      correctAnswers: Number(attempt.score || 0),
      totalQuestions: Number(attempt.totalQuestions || qz.totalQuestions || 5),
      timestamp: ts,
    });
    if (!entry.lastPracticedAt || ts > entry.lastPracticedAt) {
      entry.lastPracticedAt = ts;
    }

    const resps = responsesByAttempt.get(attempt.id) ?? [];
    const key = topicKey(entry.subjectName, entry.topicName);
    const qCounts = wrongQuestionCounts.get(key) ?? new Map<string, number>();
    for (const r of resps) {
      if (!r.isCorrect) {
        const q = questionById.get(r.questionId);
        const normQ = (q?.questionText ?? `q_${r.questionId}`).trim().toLowerCase().slice(0, 120);
        qCounts.set(normQ, (qCounts.get(normQ) ?? 0) + 1);
      }
    }
    wrongQuestionCounts.set(key, qCounts);
  }

  // Incorporate mock test attempts per question topic
  const sortedMockAttempts = [...mockAttemptRows].sort(
    (a, b) => new Date(a.completedAt).getTime() - new Date(b.completedAt).getTime()
  );
  for (const ma of sortedMockAttempts) {
    const mt = mockById.get(ma.mockTestId);
    if (!mt) continue;
    const ts = new Date(ma.completedAt).toISOString();
    const perTopicStats = new Map<string, { correct: number; total: number }>();
    for (const ans of ma.answersJson ?? []) {
      const q = (mt.questionsJson ?? []).find((item) => item.index === ans.questionIndex);
      const tName = q?.topic?.trim() || mt.title;
      const cur = perTopicStats.get(tName) ?? { correct: 0, total: 0 };
      cur.total += 1;
      if (ans.isCorrect) cur.correct += 1;
      perTopicStats.set(tName, cur);
    }
    for (const [tName, st] of perTopicStats.entries()) {
      const entry = ensureTopic(mt.subjectName, tName, mt.subjectId);
      const pct = st.total > 0 ? Math.round((st.correct / st.total) * 100) : Number(ma.percentage || 0);
      entry.attempts.push({
        percentage: pct,
        correctAnswers: st.correct,
        totalQuestions: st.total,
        timestamp: ts,
      });
      if (!entry.lastPracticedAt || ts > entry.lastPracticedAt) {
        entry.lastPracticedAt = ts;
      }
    }
  }

  // Syllabus topic completion
  for (const et of topicRows) {
    const syl = syllabusById.get(et.syllabusId);
    const subjName = syl?.subjectName ?? 'General';
    const subjId = syl?.subjectId ?? null;
    const entry = ensureTopic(subjName, et.topicName, subjId);
    entry.topicCompletionPct = Math.max(entry.topicCompletionPct, et.completed ? 100 : 0);
  }

  // Study sessions completion contributes topic completion when not already 100%
  for (const ss of sessionRows) {
    const entry = ensureTopic(ss.subjectName, ss.topic, ss.subjectId);
    if (ss.completed) {
      entry.topicCompletionPct = Math.max(entry.topicCompletionPct, 75);
      const ts = new Date(ss.createdAt).toISOString();
      if (!entry.lastPracticedAt || ts > entry.lastPracticedAt) {
        entry.lastPracticedAt = ts;
      }
    }
  }

  // Completed revision sessions with postRevisionScore
  for (const rev of revisionRows) {
    const entry = ensureTopic(rev.subjectName, rev.topicName, rev.subjectId);
    if (rev.status === 'completed' && typeof rev.postRevisionScore === 'number') {
      entry.revisionScores.push({
        score: rev.postRevisionScore,
        completedAt: new Date(rev.completedAt ?? rev.updatedAt).toISOString(),
      });
    }
  }

  // Calculate repeated mistakes per topic:
  // Any question missed >=2 times OR >=2 low-scoring (<60%) quiz attempts on same topic
  for (const [key, entry] of topicMap.entries()) {
    const qCounts = wrongQuestionCounts.get(key);
    let repeatedQ = 0;
    if (qCounts) {
      for (const cnt of qCounts.values()) {
        if (cnt >= 2) repeatedQ += cnt - 1;
      }
    }
    const lowAttempts = entry.attempts.filter((a) => a.percentage < 60).length;
    entry.repeatedMistakeCount = repeatedQ + (lowAttempts >= 2 ? lowAttempts - 1 : 0);
  }

  // Ensure enrolled subjects without topics still appear only if student has enrolled & syllabus exists (do not fabricate fake topics)
  for (const enrolled of enrolledRows) {
    const subj = subjectById.get(enrolled.subjectId);
    if (!subj) continue;
    const hasTopicForSubj = Array.from(topicMap.values()).some(
      (t) => t.subjectName.toLowerCase() === subj.name.toLowerCase()
    );
    if (!hasTopicForSubj) {
      // Only inspect study sessions or quizzes; do not invent arbitrary activity
    }
  }

  const sessionHours = sessionRows
    .filter((s) => s.completed)
    .reduce((acc, s) => acc + (s.actualHours > 0 ? s.actualHours : s.durationHours), 0);
  const logHours = activityRows.reduce((acc, l) => acc + Number(l.hoursLogged || 0), 0);
  const quizMinutes = completedQuizAttempts.reduce(
    (acc, a) => acc + Math.max(0, Number(a.timeTakenSeconds || 0)) / 60,
    0
  );
  const totalStudyHours = Number((Math.max(sessionHours, logHours) + quizMinutes / 60).toFixed(1));

  const cutoff14 = Date.now() - 14 * 86400_000;
  const activeDaySet = new Set<string>();
  for (const l of activityRows) {
    if (new Date(l.createdAt).getTime() >= cutoff14) {
      activeDaySet.add(new Date(l.createdAt).toISOString().slice(0, 10));
    }
  }
  for (const a of completedQuizAttempts) {
    const d = new Date(a.completedAt ?? a.startedAt);
    if (d.getTime() >= cutoff14) activeDaySet.add(d.toISOString().slice(0, 10));
  }
  for (const s of sessionRows) {
    if (s.completed && s.sessionDate >= new Date(cutoff14).toISOString().slice(0, 10)) {
      activeDaySet.add(s.sessionDate);
    }
  }

  const prefs = prefRows[0];
  const existingProfile = existingProfiles[0];
  const weights = normalizeWeights(
    customWeights ?? existingProfile?.configurableWeightsJson ?? DEFAULT_SCORING_WEIGHTS
  );
  const weakThreshold = Number(
    overrideThreshold ?? prefs?.learningTwinThreshold ?? prefs?.weakTopicThreshold ?? 60
  );

  return {
    userId,
    weakThreshold,
    weights,
    topics: Array.from(topicMap.values()),
    studyMetrics: {
      totalStudyHours,
      activeDaysLast14: activeDaySet.size,
      completedSessionsCount: sessionRows.filter((s) => s.completed).length,
      totalSessionsCount: sessionRows.length,
      completedTasksCount: taskRows.filter((t) => t.status === 'completed').length,
      totalTasksCount: taskRows.length,
      currentStreak: streakRows[0]?.currentStreak ?? 0,
    },
  };
}

function buildRuleRecommendationsForTopic(t: AnalyzedTopicOutput): Array<{
  subjectId: number | null;
  subjectName: string;
  topicName: string;
  recommendedAction: string;
  reason: string;
  priority: 'high' | 'medium' | 'low';
  suggestedDurationMinutes: number;
  expectedOutcome: string;
  dedupKey: string;
}> {
  const recs: Array<{
    subjectId: number | null;
    subjectName: string;
    topicName: string;
    recommendedAction: string;
    reason: string;
    priority: 'high' | 'medium' | 'low';
    suggestedDurationMinutes: number;
    expectedOutcome: string;
    dedupKey: string;
  }> = [];

  if (t.classification === 'Needs Improvement') {
    recs.push({
      subjectId: t.subjectId,
      subjectName: t.subjectName,
      topicName: t.topicName,
      recommendedAction: `Complete a focused 45-minute concept review & 5-question diagnostic quiz on ${t.topicName}.`,
      reason: t.classificationReason,
      priority: 'high',
      suggestedDurationMinutes: 45,
      expectedOutcome: `Lift ${t.topicName} mastery above 65% and resolve repeated mistakes.`,
      dedupKey: `rule::weak::${t.subjectName.toLowerCase()}::${t.topicName.toLowerCase()}`,
    });
  } else if (t.classification === 'Developing') {
    recs.push({
      subjectId: t.subjectId,
      subjectName: t.subjectName,
      topicName: t.topicName,
      recommendedAction:
        t.attemptsCount === 1
          ? `Take a follow-up practice quiz on ${t.topicName} to build multi-attempt mastery evidence.`
          : `Practice 30 minutes of solved examples and flashcards for ${t.topicName}.`,
      reason: t.classificationReason,
      priority: 'medium',
      suggestedDurationMinutes: 30,
      expectedOutcome: `Move ${t.topicName} from Developing into Good (>=70% mastery).`,
      dedupKey: `rule::developing::${t.subjectName.toLowerCase()}::${t.topicName.toLowerCase()}`,
    });
  } else if (t.classification === 'Strong' && t.revisionPriority >= 20) {
    recs.push({
      subjectId: t.subjectId,
      subjectName: t.subjectName,
      topicName: t.topicName,
      recommendedAction: `Do a quick 15-minute spaced recall check on ${t.topicName}.`,
      reason: `Strong mastery (${t.masteryScore}%), periodic recall keeps long-term retention sharp.`,
      priority: 'low',
      suggestedDurationMinutes: 15,
      expectedOutcome: 'Sustain Strong retention above 85%.',
      dedupKey: `rule::retain::${t.subjectName.toLowerCase()}::${t.topicName.toLowerCase()}`,
    });
  }
  return recs;
}

export async function runLearningTwinAnalysis(
  userId: number,
  options?: {
    triggerSource?: 'manual' | 'quiz_submitted' | 'revision_completed' | 'scheduled';
    weights?: Partial<ScoringWeights> | null;
    weakThreshold?: number | null;
  }
) {
  const triggerSource = options?.triggerSource ?? 'manual';
  const payload = await collectStudentTelemetry(
    userId,
    options?.weights ?? null,
    options?.weakThreshold ?? null
  );
  const analysis = await runPythonAnalyzer(payload);
  const now = new Date();
  const todayStr = now.toISOString().slice(0, 10);

  // 1. Upsert student_learning_profiles
  const [profile] = await db
    .insert(studentLearningProfiles)
    .values({
      userId,
      overallProgressScore: analysis.overallProgressScore,
      academicPerformanceScore: analysis.academicPerformanceScore,
      learningConsistencyScore: analysis.learningConsistencyScore,
      totalStudyHours: analysis.totalStudyHours,
      completedTopicsCount: analysis.completedTopicsCount,
      inProgressTopicsCount: analysis.inProgressTopicsCount,
      revisionTopicsCount: analysis.revisionTopicsCount,
      totalQuizzesAttempted: analysis.totalQuizzesAttempted,
      avgQuizAccuracy: analysis.avgQuizAccuracy,
      strongSubjectsJson: analysis.strongSubjects,
      weakSubjectsJson: analysis.weakSubjects,
      configurableWeightsJson: analysis.weights,
      analysisMetadataJson: analysis.analysisMetadata,
      lastAnalyzedAt: now,
      updatedAt: now,
    })
    .onConflictDoUpdate({
      target: studentLearningProfiles.userId,
      set: {
        overallProgressScore: analysis.overallProgressScore,
        academicPerformanceScore: analysis.academicPerformanceScore,
        learningConsistencyScore: analysis.learningConsistencyScore,
        totalStudyHours: analysis.totalStudyHours,
        completedTopicsCount: analysis.completedTopicsCount,
        inProgressTopicsCount: analysis.inProgressTopicsCount,
        revisionTopicsCount: analysis.revisionTopicsCount,
        totalQuizzesAttempted: analysis.totalQuizzesAttempted,
        avgQuizAccuracy: analysis.avgQuizAccuracy,
        strongSubjectsJson: analysis.strongSubjects,
        weakSubjectsJson: analysis.weakSubjects,
        configurableWeightsJson: analysis.weights,
        analysisMetadataJson: analysis.analysisMetadata,
        lastAnalyzedAt: now,
        updatedAt: now,
      },
    })
    .returning();

  // 2. Upsert topic_performance rows
  const persistedTopics = [];
  for (const t of analysis.topics) {
    const [row] = await db
      .insert(topicPerformance)
      .values({
        userId,
        subjectId: t.subjectId,
        subjectName: t.subjectName,
        topicName: t.topicName,
        attemptsCount: t.attemptsCount,
        correctAnswers: t.correctAnswers,
        totalQuestionsAnswered: t.totalQuestionsAnswered,
        repeatedMistakeCount: t.repeatedMistakeCount,
        quizAccuracy: t.quizAccuracy,
        recentPerformance: t.recentPerformance,
        revisionPerformance: t.revisionPerformance,
        topicCompletionPct: t.topicCompletionPct,
        masteryScore: t.masteryScore,
        classification: t.classification,
        classificationReason: t.classificationReason,
        revisionPriority: t.revisionPriority,
        improvementTrend: t.improvementTrend,
        trendSlope: t.trendSlope,
        practiceRequirement: t.practiceRequirement,
        lastPracticedAt: t.lastPracticedAt ? new Date(t.lastPracticedAt) : null,
        updatedAt: now,
      })
      .onConflictDoUpdate({
        target: [
          topicPerformance.userId,
          topicPerformance.subjectName,
          topicPerformance.topicName,
        ],
        set: {
          subjectId: t.subjectId,
          attemptsCount: t.attemptsCount,
          correctAnswers: t.correctAnswers,
          totalQuestionsAnswered: t.totalQuestionsAnswered,
          repeatedMistakeCount: t.repeatedMistakeCount,
          quizAccuracy: t.quizAccuracy,
          recentPerformance: t.recentPerformance,
          revisionPerformance: t.revisionPerformance,
          topicCompletionPct: t.topicCompletionPct,
          masteryScore: t.masteryScore,
          classification: t.classification,
          classificationReason: t.classificationReason,
          revisionPriority: t.revisionPriority,
          improvementTrend: t.improvementTrend,
          trendSlope: t.trendSlope,
          practiceRequirement: t.practiceRequirement,
          lastPracticedAt: t.lastPracticedAt ? new Date(t.lastPracticedAt) : null,
          updatedAt: now,
        },
      })
      .returning();
    persistedTopics.push(row);
  }

  // 3. Record learning_analysis_history
  const strongCount = analysis.topics.filter((t) => t.classification === 'Strong').length;
  const goodCount = analysis.topics.filter((t) => t.classification === 'Good').length;
  const developingCount = analysis.topics.filter((t) => t.classification === 'Developing').length;
  const needsImprovementCount = analysis.topics.filter(
    (t) => t.classification === 'Needs Improvement'
  ).length;
  const notStartedCount = analysis.topics.filter((t) => t.classification === 'Not Started').length;

  const [historyEntry] = await db
    .insert(learningAnalysisHistory)
    .values({
      userId,
      triggerSource,
      engineMode: analysis.analysisMetadata.engineMode,
      overallScore: analysis.overallProgressScore,
      consistencyScore: analysis.learningConsistencyScore,
      topicsAnalyzed: analysis.topics.length,
      weakTopicsDetected: needsImprovementCount,
      summaryJson: {
        strongCount,
        goodCount,
        developingCount,
        needsImprovementCount,
        notStartedCount,
        notes: analysis.hasActivityData
          ? `Analyzed ${analysis.topics.length} topic(s) using ${analysis.analysisMetadata.engineMode}.`
          : 'No study or quiz activity recorded yet; baseline profile initialized.',
      },
    })
    .returning();

  // 4. Upsert daily progress snapshot
  await db
    .insert(learningProgressSnapshots)
    .values({
      userId,
      snapshotDate: todayStr,
      overallProgressScore: analysis.overallProgressScore,
      academicPerformanceScore: analysis.academicPerformanceScore,
      avgQuizAccuracy: analysis.avgQuizAccuracy,
      totalStudyHours: analysis.totalStudyHours,
      consistencyScore: analysis.learningConsistencyScore,
      completedTopicsCount: analysis.completedTopicsCount,
      weakTopicsCount: needsImprovementCount,
    })
    .onConflictDoUpdate({
      target: [learningProgressSnapshots.userId, learningProgressSnapshots.snapshotDate],
      set: {
        overallProgressScore: analysis.overallProgressScore,
        academicPerformanceScore: analysis.academicPerformanceScore,
        avgQuizAccuracy: analysis.avgQuizAccuracy,
        totalStudyHours: analysis.totalStudyHours,
        consistencyScore: analysis.learningConsistencyScore,
        completedTopicsCount: analysis.completedTopicsCount,
        weakTopicsCount: needsImprovementCount,
      },
    });

  // 5. Generate deduplicated rule-based recommendations
  const existingRecs = await db
    .select()
    .from(learningRecommendations)
    .where(eq(learningRecommendations.userId, userId));
  const blockedKeys = new Set(existingRecs.map((r) => r.dedupKey));

  const candidateRecs = analysis.topics
    .flatMap(buildRuleRecommendationsForTopic)
    .slice(0, 6);

  for (const rec of candidateRecs) {
    if (blockedKeys.has(rec.dedupKey)) continue;
    blockedKeys.add(rec.dedupKey);
    await db.insert(learningRecommendations).values({
      userId,
      subjectId: rec.subjectId,
      subjectName: rec.subjectName,
      topicName: rec.topicName,
      recommendedAction: rec.recommendedAction,
      reason: rec.reason,
      priority: rec.priority,
      suggestedDurationMinutes: rec.suggestedDurationMinutes,
      expectedOutcome: rec.expectedOutcome,
      status: 'active',
      sourceEngine: 'rule_engine',
      dedupKey: rec.dedupKey,
    });
  }

  // 6. Generate data-backed learning insights (deduplicated by title)
  if (analysis.hasActivityData) {
    const existingInsights = await db
      .select()
      .from(learningInsights)
      .where(eq(learningInsights.userId, userId));
    const recentTitles = new Set(
      existingInsights
        .filter((ins) => new Date(ins.createdAt).toISOString().slice(0, 10) === todayStr)
        .map((ins) => ins.title)
    );

    const candidateInsights: Array<{
      title: string;
      explanation: string;
      subjectName: string;
      topicName: string;
      insightType: 'improvement' | 'decline' | 'consistency' | 'imbalance' | 'milestone';
      supportingMetricsJson: Record<string, string | number>;
      recommendedAction: string;
    }> = [];

    const decliningTopic = analysis.topics.find((t) => t.improvementTrend === 'declining');
    if (decliningTopic) {
      candidateInsights.push({
        title: `Accuracy drop detected in ${decliningTopic.topicName}`,
        explanation: `${decliningTopic.topicName} (${decliningTopic.subjectName}) shows a declining trend (slope ${decliningTopic.trendSlope}) across ${decliningTopic.attemptsCount} attempts with recent score ${decliningTopic.recentPerformance}%.`,
        subjectName: decliningTopic.subjectName,
        topicName: decliningTopic.topicName,
        insightType: 'decline',
        supportingMetricsJson: {
          masteryScore: decliningTopic.masteryScore,
          recentPerformance: decliningTopic.recentPerformance,
          attemptsCount: decliningTopic.attemptsCount,
          trendSlope: decliningTopic.trendSlope,
        },
        recommendedAction: `Schedule a 45-minute spaced revision session for ${decliningTopic.topicName} and review missed questions.`,
      });
    }

    const improvingTopic = analysis.topics.find((t) => t.improvementTrend === 'improving');
    if (improvingTopic) {
      candidateInsights.push({
        title: `Positive momentum in ${improvingTopic.topicName}`,
        explanation: `Your score trend in ${improvingTopic.topicName} (${improvingTopic.subjectName}) is climbing (slope +${improvingTopic.trendSlope}) to ${improvingTopic.recentPerformance}% recent performance.`,
        subjectName: improvingTopic.subjectName,
        topicName: improvingTopic.topicName,
        insightType: 'improvement',
        supportingMetricsJson: {
          masteryScore: improvingTopic.masteryScore,
          recentPerformance: improvingTopic.recentPerformance,
          trendSlope: improvingTopic.trendSlope,
        },
        recommendedAction: `Keep ${improvingTopic.topicName} sharp with one spaced recall quiz next week.`,
      });
    }

    if (analysis.strongSubjects.length > 0 && analysis.weakSubjects.length > 0) {
      const topS = analysis.strongSubjects[0];
      const lowS = analysis.weakSubjects[0];
      candidateInsights.push({
        title: `Subject balance gap: ${topS.subjectName} vs ${lowS.subjectName}`,
        explanation: `You average ${topS.score}% in ${topS.subjectName} compared to ${lowS.score}% in ${lowS.subjectName}. Rebalancing study blocks can raise your overall progress faster.`,
        subjectName: lowS.subjectName,
        topicName: '',
        insightType: 'imbalance',
        supportingMetricsJson: {
          strongestScore: topS.score,
          weakestScore: lowS.score,
        },
        recommendedAction: `Shift 1 extra study block per day toward ${lowS.subjectName} weak topics.`,
      });
    }

    for (const ins of candidateInsights.slice(0, 3)) {
      if (recentTitles.has(ins.title)) continue;
      recentTitles.add(ins.title);
      await db.insert(learningInsights).values({
        userId,
        ...ins,
      });
    }
  }

  return {
    profile,
    topics: persistedTopics,
    analysisMetadata: analysis.analysisMetadata,
    hasActivityData: analysis.hasActivityData,
    historyEntry,
  };
}

export async function getLearningTwinOverview(userId: number) {
  let [profile] = await db
    .select()
    .from(studentLearningProfiles)
    .where(eq(studentLearningProfiles.userId, userId));

  if (!profile) {
    const initialized = await runLearningTwinAnalysis(userId, { triggerSource: 'manual' });
    profile = initialized.profile;
  }

  const [topics, recs, insights, roadmaps, revisions, snapshots, reports, history] =
    await Promise.all([
      db
        .select()
        .from(topicPerformance)
        .where(eq(topicPerformance.userId, userId))
        .orderBy(desc(topicPerformance.revisionPriority)),
      db
        .select()
        .from(learningRecommendations)
        .where(
          and(
            eq(learningRecommendations.userId, userId),
            eq(learningRecommendations.status, 'active')
          )
        )
        .orderBy(desc(learningRecommendations.createdAt))
        .limit(10),
      db
        .select()
        .from(learningInsights)
        .where(eq(learningInsights.userId, userId))
        .orderBy(desc(learningInsights.createdAt))
        .limit(8),
      db
        .select()
        .from(learningRoadmaps)
        .where(eq(learningRoadmaps.userId, userId))
        .orderBy(desc(learningRoadmaps.updatedAt))
        .limit(6),
      db
        .select()
        .from(revisionSessions)
        .where(eq(revisionSessions.userId, userId))
        .orderBy(revisionSessions.scheduledDate)
        .limit(15),
      db
        .select()
        .from(learningProgressSnapshots)
        .where(eq(learningProgressSnapshots.userId, userId))
        .orderBy(learningProgressSnapshots.snapshotDate)
        .limit(30),
      db
        .select()
        .from(weeklyLearningReports)
        .where(eq(weeklyLearningReports.userId, userId))
        .orderBy(desc(weeklyLearningReports.createdAt))
        .limit(1),
      db
        .select()
        .from(learningAnalysisHistory)
        .where(eq(learningAnalysisHistory.userId, userId))
        .orderBy(desc(learningAnalysisHistory.createdAt))
        .limit(5),
    ]);

  const hasActivityData =
    profile.totalQuizzesAttempted > 0 ||
    profile.totalStudyHours > 0 ||
    profile.completedTopicsCount > 0 ||
    profile.inProgressTopicsCount > 0 ||
    profile.revisionTopicsCount > 0;

  return {
    profile,
    hasActivityData,
    dataSufficiencyMessage: hasActivityData
      ? 'Your AI Learning Twin reflects verified activity from PostgreSQL.'
      : 'No study sessions, syllabus progress, or quizzes recorded yet. Complete your first quiz or study session to unlock personalized insights.',
    topicsSummary: {
      total: topics.length,
      strong: topics.filter((t) => t.classification === 'Strong').length,
      good: topics.filter((t) => t.classification === 'Good').length,
      developing: topics.filter((t) => t.classification === 'Developing').length,
      needsImprovement: topics.filter((t) => t.classification === 'Needs Improvement').length,
      notStarted: topics.filter((t) => t.classification === 'Not Started').length,
    },
    strengths: topics.filter((t) => t.classification === 'Strong' || t.classification === 'Good'),
    weaknesses: topics.filter(
      (t) => t.classification === 'Needs Improvement' || t.classification === 'Developing'
    ),
    recommendations: recs,
    insights,
    roadmaps,
    upcomingRevisions: revisions.filter((r) => r.status === 'scheduled'),
    progressSnapshots: snapshots,
    latestWeeklyReport: reports[0] ?? null,
    recentAnalyses: history,
  };
}

export async function getStudentProfileDetails(userId: number) {
  let [profile] = await db
    .select()
    .from(studentLearningProfiles)
    .where(eq(studentLearningProfiles.userId, userId));
  if (!profile) {
    profile = (await runLearningTwinAnalysis(userId, { triggerSource: 'manual' })).profile;
  }
  const [userRow] = await db.select().from(users).where(eq(users.id, userId));
  const [prefs] = await db
    .select()
    .from(automationPreferences)
    .where(eq(automationPreferences.userId, userId));

  return {
    profile,
    student: userRow
      ? {
          id: userRow.id,
          displayName: userRow.displayName,
          email: userRow.email,
          branch: userRow.branch,
          semester: userRow.semester,
          college: userRow.college,
          dailyStudyGoalHours: userRow.dailyStudyGoalHours,
        }
      : null,
    preferences: {
      learningTwinThreshold: prefs?.learningTwinThreshold ?? 60,
      revisionIntervalsJson: prefs?.revisionIntervalsJson ?? [1, 3, 7, 14],
    },
  };
}

export async function getStrengthsForUser(userId: number) {
  const rows = await db
    .select()
    .from(topicPerformance)
    .where(eq(topicPerformance.userId, userId))
    .orderBy(desc(topicPerformance.masteryScore));

  return rows.filter((t) => t.classification === 'Strong' || t.classification === 'Good');
}

export async function getWeaknessesForUser(userId: number) {
  const rows = await db
    .select()
    .from(topicPerformance)
    .where(eq(topicPerformance.userId, userId))
    .orderBy(desc(topicPerformance.revisionPriority));

  return rows.filter(
    (t) => t.classification === 'Needs Improvement' || t.classification === 'Developing'
  );
}

export async function getRoadmapsForUser(userId: number) {
  const roadmaps = await db
    .select()
    .from(learningRoadmaps)
    .where(eq(learningRoadmaps.userId, userId))
    .orderBy(desc(learningRoadmaps.updatedAt));

  if (roadmaps.length === 0) return [];
  const ids = roadmaps.map((r) => r.id);
  const items = await db
    .select()
    .from(roadmapTopics)
    .where(and(eq(roadmapTopics.userId, userId), inArray(roadmapTopics.roadmapId, ids)))
    .orderBy(roadmapTopics.sequenceOrder);

  const byRoadmap = new Map<number, typeof items>();
  for (const item of items) {
    const arr = byRoadmap.get(item.roadmapId) ?? [];
    arr.push(item);
    byRoadmap.set(item.roadmapId, arr);
  }

  return roadmaps.map((rm) => ({
    ...rm,
    topics: byRoadmap.get(rm.id) ?? [],
  }));
}

export async function generateRoadmapForUser(
  userId: number,
  input: {
    subjectId?: number | null;
    subjectName: string;
    title?: string;
    dailyAvailabilityHours?: number;
    targetCompletionDate?: string;
    topics?: string[];
  }
) {
  const cleanSubj = input.subjectName.trim();
  const dailyHours = Math.max(0.5, Math.min(12, Number(input.dailyAvailabilityHours || 2)));

  const [subjRows, perfRows, syllabiRows] = await Promise.all([
    db.select().from(subjects).where(eq(subjects.name, cleanSubj)),
    db.select().from(topicPerformance).where(eq(topicPerformance.userId, userId)),
    db.select().from(examSyllabi).where(eq(examSyllabi.userId, userId)),
  ]);

  const matchedSubject = subjRows[0] ?? null;
  const subjPerf = perfRows.filter(
    (p) => p.subjectName.toLowerCase() === cleanSubj.toLowerCase()
  );
  const perfByTopic = new Map(subjPerf.map((p) => [p.topicName.toLowerCase(), p]));

  const matchingSyllabus = syllabiRows.find(
    (s) => s.subjectName.toLowerCase() === cleanSubj.toLowerCase()
  );
  const syllabusTopicRows = matchingSyllabus
    ? await db
        .select()
        .from(examTopics)
        .where(and(eq(examTopics.userId, userId), eq(examTopics.syllabusId, matchingSyllabus.id)))
    : [];

  const candidateTopicNames = new Set<string>();
  for (const t of input.topics ?? []) {
    if (t.trim()) candidateTopicNames.add(t.trim());
  }
  for (const st of syllabusTopicRows) {
    candidateTopicNames.add(st.topicName.trim());
  }
  for (const p of subjPerf) {
    candidateTopicNames.add(p.topicName.trim());
  }

  if (candidateTopicNames.size === 0) {
    // Provide structured foundational units if student has no syllabus topics yet
    [
      `${cleanSubj} Foundations & Core Terminology`,
      `${cleanSubj} Core Algorithms & Models`,
      `${cleanSubj} Problem Solving & Case Studies`,
      `${cleanSubj} Comprehensive Revision & Mock Practice`,
    ].forEach((t) => candidateTopicNames.add(t));
  }

  // Sort: Needs Improvement / Developing first (with foundational topics ahead of advanced ones)
  const rankForTopic = (name: string) => {
    const perf = perfByTopic.get(name.toLowerCase());
    if (!perf) return 50;
    if (perf.classification === 'Needs Improvement') return 10;
    if (perf.classification === 'Developing') return 25;
    if (perf.classification === 'Not Started') return 40;
    if (perf.classification === 'Good') return 70;
    return 90;
  };

  const orderedNames = Array.from(candidateTopicNames).sort((a, b) => {
    const aFoundational = /foundation|intro|basic|fundamental/i.test(a) ? -15 : 0;
    const bFoundational = /foundation|intro|basic|fundamental/i.test(b) ? -15 : 0;
    return rankForTopic(a) + aFoundational - (rankForTopic(b) + bFoundational);
  });

  const startDate = new Date();
  let cumulativeHours = 0;

  const topicPayloads = orderedNames.map((name, idx) => {
    const perf = perfByTopic.get(name.toLowerCase());
    const masteryStatus = perf?.classification ?? 'Not Started';
    const priorityLevel: 'high' | 'medium' | 'low' =
      masteryStatus === 'Needs Improvement'
        ? 'high'
        : masteryStatus === 'Developing' || masteryStatus === 'Not Started'
        ? 'medium'
        : 'low';
    const estimatedHours =
      masteryStatus === 'Needs Improvement' ? 3 : masteryStatus === 'Developing' ? 2 : 1.5;
    cumulativeHours += estimatedHours;
    const offsetDays = Math.ceil(cumulativeHours / dailyHours);
    const targetDate = new Date(startDate.getTime() + offsetDays * 86400_000)
      .toISOString()
      .slice(0, 10);

    return {
      topicName: name,
      sequenceOrder: idx + 1,
      prerequisiteTopic: idx > 0 ? orderedNames[idx - 1] : '',
      masteryStatus,
      priorityLevel,
      estimatedHours,
      completed: masteryStatus === 'Strong',
      targetDate,
      notes: perf?.classificationReason ?? 'Ordered by mastery priority and prerequisite flow.',
    };
  });

  const completedCount = topicPayloads.filter((t) => t.completed).length;
  const progressPct =
    topicPayloads.length > 0 ? Math.round((completedCount / topicPayloads.length) * 100) : 0;
  const computedTargetEnd =
    input.targetCompletionDate?.trim() ||
    topicPayloads[topicPayloads.length - 1]?.targetDate ||
    new Date(Date.now() + 14 * 86400_000).toISOString().slice(0, 10);

  const [roadmap] = await db
    .insert(learningRoadmaps)
    .values({
      userId,
      subjectId: input.subjectId ?? matchedSubject?.id ?? null,
      subjectName: matchedSubject?.name ?? cleanSubj,
      title: input.title?.trim() || `${matchedSubject?.name ?? cleanSubj} Adaptive Learning Roadmap`,
      status: 'draft',
      dailyAvailabilityHours: dailyHours,
      targetCompletionDate: computedTargetEnd,
      progressPct,
    })
    .returning();

  const insertedTopics = [];
  for (const tp of topicPayloads) {
    const [row] = await db
      .insert(roadmapTopics)
      .values({
        roadmapId: roadmap.id,
        userId,
        ...tp,
      })
      .returning();
    insertedTopics.push(row);
  }

  return { ...roadmap, topics: insertedTopics };
}

export async function updateRoadmapForUser(
  userId: number,
  roadmapId: number,
  patch: {
    status?: 'draft' | 'approved' | 'active' | 'completed';
    title?: string;
    dailyAvailabilityHours?: number;
    targetCompletionDate?: string;
  }
) {
  const [existing] = await db
    .select()
    .from(learningRoadmaps)
    .where(and(eq(learningRoadmaps.id, roadmapId), eq(learningRoadmaps.userId, userId)));
  if (!existing) return null;

  const now = new Date();
  const [updated] = await db
    .update(learningRoadmaps)
    .set({
      ...(patch.status ? { status: patch.status } : {}),
      ...(patch.status === 'approved' && !existing.approvedAt ? { approvedAt: now } : {}),
      ...(patch.title ? { title: patch.title } : {}),
      ...(typeof patch.dailyAvailabilityHours === 'number'
        ? { dailyAvailabilityHours: patch.dailyAvailabilityHours }
        : {}),
      ...(patch.targetCompletionDate !== undefined
        ? { targetCompletionDate: patch.targetCompletionDate }
        : {}),
      updatedAt: now,
    })
    .where(and(eq(learningRoadmaps.id, roadmapId), eq(learningRoadmaps.userId, userId)))
    .returning();

  const topics = await db
    .select()
    .from(roadmapTopics)
    .where(and(eq(roadmapTopics.roadmapId, roadmapId), eq(roadmapTopics.userId, userId)))
    .orderBy(roadmapTopics.sequenceOrder);

  return { ...updated, topics };
}

export async function updateRoadmapTopicForUser(
  userId: number,
  roadmapId: number,
  topicId: number,
  patch: {
    completed?: boolean;
    sequenceOrder?: number;
    priorityLevel?: 'high' | 'medium' | 'low';
    estimatedHours?: number;
    notes?: string;
  }
) {
  const [existing] = await db
    .select()
    .from(roadmapTopics)
    .where(
      and(
        eq(roadmapTopics.id, topicId),
        eq(roadmapTopics.roadmapId, roadmapId),
        eq(roadmapTopics.userId, userId)
      )
    );
  if (!existing) return null;

  const now = new Date();
  const [updatedTopic] = await db
    .update(roadmapTopics)
    .set({
      ...(typeof patch.completed === 'boolean' ? { completed: patch.completed } : {}),
      ...(typeof patch.sequenceOrder === 'number' ? { sequenceOrder: patch.sequenceOrder } : {}),
      ...(patch.priorityLevel ? { priorityLevel: patch.priorityLevel } : {}),
      ...(typeof patch.estimatedHours === 'number' ? { estimatedHours: patch.estimatedHours } : {}),
      ...(patch.notes !== undefined ? { notes: patch.notes } : {}),
      updatedAt: now,
    })
    .where(
      and(
        eq(roadmapTopics.id, topicId),
        eq(roadmapTopics.roadmapId, roadmapId),
        eq(roadmapTopics.userId, userId)
      )
    )
    .returning();

  const allTopics = await db
    .select()
    .from(roadmapTopics)
    .where(and(eq(roadmapTopics.roadmapId, roadmapId), eq(roadmapTopics.userId, userId)))
    .orderBy(roadmapTopics.sequenceOrder);

  const completed = allTopics.filter((t) => t.completed).length;
  const progressPct = allTopics.length > 0 ? Math.round((completed / allTopics.length) * 100) : 0;

  await db
    .update(learningRoadmaps)
    .set({
      progressPct,
      ...(progressPct === 100 ? { status: 'completed' } : {}),
      updatedAt: now,
    })
    .where(and(eq(learningRoadmaps.id, roadmapId), eq(learningRoadmaps.userId, userId)));

  return { topic: updatedTopic, progressPct, topics: allTopics };
}

export async function getRecommendationsForUser(userId: number, status?: string) {
  const rows = await db
    .select()
    .from(learningRecommendations)
    .where(eq(learningRecommendations.userId, userId))
    .orderBy(desc(learningRecommendations.createdAt));

  return status ? rows.filter((r) => r.status === status) : rows;
}

export async function generateRecommendationsForUser(userId: number, useGemini = false) {
  const analysisResult = await runLearningTwinAnalysis(userId, { triggerSource: 'manual' });
  const existingRecs = await db
    .select()
    .from(learningRecommendations)
    .where(eq(learningRecommendations.userId, userId));

  if (useGemini && process.env.GEMINI_API_KEY?.trim() && analysisResult.topics.length > 0) {
    try {
      const topFocus = analysisResult.topics.slice(0, 6).map((t) => ({
        subject: t.subjectName,
        topic: t.topicName,
        mastery: t.masteryScore,
        classification: t.classification,
        attempts: t.attemptsCount,
        trend: t.improvementTrend,
      }));
      const resp = await generateStructuredContent({
        systemInstruction:
          'You are an academic learning recommender. Produce 3 specific, non-overlapping study actions strictly from the provided student metrics. Never fabricate topics.',
        contents: `Student topic metrics: ${JSON.stringify(topFocus)}`,
        responseSchema: {
          type: Type.OBJECT,
          properties: {
            items: {
              type: Type.ARRAY,
              items: {
                type: Type.OBJECT,
                properties: {
                  subjectName: { type: Type.STRING },
                  topicName: { type: Type.STRING },
                  recommendedAction: { type: Type.STRING },
                  reason: { type: Type.STRING },
                  priority: { type: Type.STRING },
                  suggestedDurationMinutes: { type: Type.INTEGER },
                  expectedOutcome: { type: Type.STRING },
                },
                required: [
                  'subjectName',
                  'topicName',
                  'recommendedAction',
                  'reason',
                  'priority',
                  'suggestedDurationMinutes',
                  'expectedOutcome',
                ],
              },
            },
          },
          required: ['items'],
        },
      });
      const parsed = parseGeminiJson<{
        items: Array<{
          subjectName: string;
          topicName: string;
          recommendedAction: string;
          reason: string;
          priority: string;
          suggestedDurationMinutes: number;
          expectedOutcome: string;
        }>;
      }>(resp.text);

      const blockedKeys = new Set(existingRecs.map((r) => r.dedupKey));
      for (const item of parsed.items ?? []) {
        const key = `gemini::${item.subjectName.toLowerCase()}::${item.topicName.toLowerCase()}`;
        if (blockedKeys.has(key)) continue;
        blockedKeys.add(key);
        const prio =
          item.priority === 'high' || item.priority === 'low' ? item.priority : 'medium';
        await db.insert(learningRecommendations).values({
          userId,
          subjectName: item.subjectName,
          topicName: item.topicName,
          recommendedAction: item.recommendedAction,
          reason: item.reason,
          priority: prio,
          suggestedDurationMinutes: Math.max(10, Math.min(120, item.suggestedDurationMinutes || 30)),
          expectedOutcome: item.expectedOutcome,
          status: 'active',
          sourceEngine: 'gemini',
          dedupKey: key,
        });
      }
    } catch (err) {
      console.warn('Gemini recommendation enrichment skipped:', err);
    }
  }

  return getRecommendationsForUser(userId, 'active');
}

export async function updateRecommendationStatusForUser(
  userId: number,
  recommendationId: number,
  status: 'active' | 'completed' | 'dismissed'
) {
  const [updated] = await db
    .update(learningRecommendations)
    .set({
      status,
      completedAt: status === 'completed' ? new Date() : null,
      updatedAt: new Date(),
    })
    .where(
      and(
        eq(learningRecommendations.id, recommendationId),
        eq(learningRecommendations.userId, userId)
      )
    )
    .returning();
  return updated ?? null;
}

export function computeSpacedDates(
  intervals: number[],
  baseDate = new Date()
): Array<{ step: number; days: number; scheduledDate: string }> {
  const clean = intervals.filter((n) => Number.isFinite(n) && n >= 1 && n <= 90);
  const list = clean.length > 0 ? clean : [1, 3, 7, 14];
  return list.map((days, idx) => ({
    step: idx + 1,
    days,
    scheduledDate: new Date(baseDate.getTime() + days * 86400_000).toISOString().slice(0, 10),
  }));
}

export async function getRevisionSessionsForUser(userId: number, status?: string) {
  const rows = await db
    .select()
    .from(revisionSessions)
    .where(eq(revisionSessions.userId, userId))
    .orderBy(revisionSessions.scheduledDate, revisionSessions.intervalStep);

  return status ? rows.filter((r) => r.status === status) : rows;
}

export async function scheduleSpacedRevisionsForUser(
  userId: number,
  input: {
    subjectName?: string;
    topicName?: string;
    createTasks?: boolean;
  }
) {
  const [prefsRows, perfRows, existingRevs] = await Promise.all([
    db.select().from(automationPreferences).where(eq(automationPreferences.userId, userId)),
    db
      .select()
      .from(topicPerformance)
      .where(eq(topicPerformance.userId, userId))
      .orderBy(desc(topicPerformance.revisionPriority)),
    db.select().from(revisionSessions).where(eq(revisionSessions.userId, userId)),
  ]);

  const intervals = prefsRows[0]?.revisionIntervalsJson ?? [1, 3, 7, 14];
  const scheduleOffsets = computeSpacedDates(intervals);

  let targets: Array<{
    subjectId: number | null;
    subjectName: string;
    topicName: string;
    masteryScore: number;
  }> = [];

  if (input.subjectName?.trim() && input.topicName?.trim()) {
    const matchedPerf = perfRows.find(
      (p) =>
        p.subjectName.toLowerCase() === input.subjectName!.trim().toLowerCase() &&
        p.topicName.toLowerCase() === input.topicName!.trim().toLowerCase()
    );
    targets = [
      {
        subjectId: matchedPerf?.subjectId ?? null,
        subjectName: matchedPerf?.subjectName ?? input.subjectName.trim(),
        topicName: matchedPerf?.topicName ?? input.topicName.trim(),
        masteryScore: matchedPerf?.masteryScore ?? 0,
      },
    ];
  } else {
    targets = perfRows
      .filter((p) => p.classification === 'Needs Improvement' || p.classification === 'Developing')
      .slice(0, 3)
      .map((p) => ({
        subjectId: p.subjectId,
        subjectName: p.subjectName,
        topicName: p.topicName,
        masteryScore: p.masteryScore,
      }));
  }

  const activeKeys = new Set(
    existingRevs
      .filter((r) => r.status === 'scheduled')
      .map((r) => `${r.subjectName.toLowerCase()}::${r.topicName.toLowerCase()}::${r.intervalStep}`)
  );

  const created = [];
  for (const target of targets) {
    for (const slot of scheduleOffsets) {
      const dupKey = `${target.subjectName.toLowerCase()}::${target.topicName.toLowerCase()}::${slot.step}`;
      if (activeKeys.has(dupKey)) continue;
      activeKeys.add(dupKey);

      let taskId: number | null = null;
      if (input.createTasks) {
        const [taskRow] = await db
          .insert(tasks)
          .values({
            userId,
            subjectId: target.subjectId,
            subjectName: target.subjectName,
            title: `Spaced Revision #${slot.step}: ${target.topicName}`,
            description: `Interval +${slot.days} day(s) spaced repetition review for ${target.topicName}.`,
            dueDate: slot.scheduledDate,
            priority: target.masteryScore < 60 ? 'high' : 'medium',
            status: 'pending',
          })
          .returning();
        taskId = taskRow.id;
      }

      const [revRow] = await db
        .insert(revisionSessions)
        .values({
          userId,
          subjectId: target.subjectId,
          subjectName: target.subjectName,
          topicName: target.topicName,
          intervalStep: slot.step,
          intervalDays: slot.days,
          scheduledDate: slot.scheduledDate,
          status: 'scheduled',
          preRevisionScore: target.masteryScore,
          taskId,
        })
        .returning();
      created.push(revRow);
    }
  }

  return {
    scheduledCount: created.length,
    intervals,
    createdSessions: created,
  };
}

export async function updateRevisionSessionForUser(
  userId: number,
  revisionId: number,
  patch: {
    status: 'scheduled' | 'completed' | 'skipped';
    postRevisionScore?: number;
    effectivenessNote?: string;
  }
) {
  const [existing] = await db
    .select()
    .from(revisionSessions)
    .where(and(eq(revisionSessions.id, revisionId), eq(revisionSessions.userId, userId)));
  if (!existing) return null;

  const now = new Date();
  const [updated] = await db
    .update(revisionSessions)
    .set({
      status: patch.status,
      ...(typeof patch.postRevisionScore === 'number'
        ? { postRevisionScore: patch.postRevisionScore }
        : {}),
      ...(patch.effectivenessNote !== undefined
        ? { effectivenessNote: patch.effectivenessNote }
        : {}),
      completedAt: patch.status === 'completed' ? now : null,
      updatedAt: now,
    })
    .where(and(eq(revisionSessions.id, revisionId), eq(revisionSessions.userId, userId)))
    .returning();

  if (patch.status === 'completed' && existing.taskId) {
    await db
      .update(tasks)
      .set({ status: 'completed', updatedAt: now })
      .where(and(eq(tasks.id, existing.taskId), eq(tasks.userId, userId)));
  }

  if (patch.status === 'completed' && typeof patch.postRevisionScore === 'number') {
    await runLearningTwinAnalysis(userId, { triggerSource: 'revision_completed' });
  }

  return updated;
}

export async function getInsightsForUser(userId: number, limit = 20, offset = 0) {
  return db
    .select()
    .from(learningInsights)
    .where(eq(learningInsights.userId, userId))
    .orderBy(desc(learningInsights.createdAt))
    .limit(limit)
    .offset(offset);
}

export async function markInsightReadForUser(userId: number, insightId: number, isRead: boolean) {
  const [updated] = await db
    .update(learningInsights)
    .set({ isRead, updatedAt: new Date() })
    .where(and(eq(learningInsights.id, insightId), eq(learningInsights.userId, userId)))
    .returning();
  return updated ?? null;
}

export async function getWeeklyReportsForUser(userId: number, limit = 10) {
  return db
    .select()
    .from(weeklyLearningReports)
    .where(eq(weeklyLearningReports.userId, userId))
    .orderBy(desc(weeklyLearningReports.createdAt))
    .limit(limit);
}

export async function generateWeeklyReportForUser(userId: number) {
  const now = new Date();
  const weekStart = new Date(now.getTime() - 7 * 86400_000);
  const weekStartStr = weekStart.toISOString().slice(0, 10);
  const weekEndStr = now.toISOString().slice(0, 10);

  const [quizRows, attemptRows, planRows, taskRows, perfRows] = await Promise.all([
    db.select().from(quizzes).where(eq(quizzes.userId, userId)),
    db.select().from(quizAttempts).where(eq(quizAttempts.userId, userId)),
    db.select().from(studyPlans).where(eq(studyPlans.userId, userId)),
    db.select().from(tasks).where(eq(tasks.userId, userId)),
    db.select().from(topicPerformance).where(eq(topicPerformance.userId, userId)),
  ]);

  const planIds = planRows.map((p) => p.id);
  const sessionRows =
    planIds.length > 0
      ? await db.select().from(studySessions).where(inArray(studySessions.studyPlanId, planIds))
      : [];

  const recentAttempts = attemptRows.filter(
    (a) =>
      a.status === 'completed' &&
      new Date(a.completedAt ?? a.startedAt).getTime() >= weekStart.getTime()
  );
  const recentCompletedSessions = sessionRows.filter(
    (s) => s.completed && s.sessionDate >= weekStartStr
  );
  const recentCompletedTasks = taskRows.filter(
    (t) => t.status === 'completed' && new Date(t.updatedAt).getTime() >= weekStart.getTime()
  );

  const activityCount =
    recentAttempts.length + recentCompletedSessions.length + recentCompletedTasks.length;

  // Honesty check: do not generate fake weekly report if insufficient data exists
  if (activityCount === 0 && perfRows.filter((p) => p.attemptsCount > 0).length === 0) {
    return {
      insufficientData: true,
      message:
        'Insufficient learning activity in the last 7 days to generate a meaningful weekly report. Complete at least one quiz, study session, or task first.',
      report: null,
    };
  }

  const quizById = new Map(quizRows.map((q) => [q.id, q]));
  const avgQuizAccuracy =
    recentAttempts.length > 0
      ? Number(
          (
            recentAttempts.reduce((a, b) => a + Number(b.percentage || 0), 0) /
            recentAttempts.length
          ).toFixed(1)
        )
      : perfRows.filter((p) => p.attemptsCount > 0).length > 0
      ? Number(
          (
            perfRows
              .filter((p) => p.attemptsCount > 0)
              .reduce((a, p) => a + p.quizAccuracy, 0) /
            perfRows.filter((p) => p.attemptsCount > 0).length
          ).toFixed(1)
        )
      : 0;

  const totalStudyHours = Number(
    recentCompletedSessions
      .reduce((acc, s) => acc + (s.actualHours > 0 ? s.actualHours : s.durationHours), 0)
      .toFixed(1)
  );

  // Subject averages from topicPerformance
  const subjScores = new Map<string, number[]>();
  for (const p of perfRows) {
    if (p.classification === 'Not Started') continue;
    const arr = subjScores.get(p.subjectName) ?? [];
    arr.push(p.masteryScore);
    subjScores.set(p.subjectName, arr);
  }
  const subjAverages = Array.from(subjScores.entries())
    .map(([name, vals]) => ({
      name,
      avg: Number((vals.reduce((a, b) => a + b, 0) / vals.length).toFixed(1)),
    }))
    .sort((a, b) => b.avg - a.avg);

  const strongestSubject = subjAverages[0]?.name ?? quizById.get(recentAttempts[0]?.quizId ?? -1)?.subjectName ?? 'N/A';
  const weakestSubject =
    subjAverages.length > 1 ? subjAverages[subjAverages.length - 1].name : subjAverages[0]?.name ?? 'N/A';

  const improvedTopics = perfRows
    .filter((p) => p.improvementTrend === 'improving')
    .map((p) => `${p.topicName} (${p.subjectName})`);
  const revisionNeededTopics = perfRows
    .filter((p) => p.classification === 'Needs Improvement' || p.classification === 'Developing')
    .slice(0, 5)
    .map((p) => `${p.topicName} (${p.masteryScore}%)`);

  const completedGoalsCount = recentCompletedTasks.length + recentCompletedSessions.length;
  const pendingGoalsCount = taskRows.filter((t) => t.status === 'pending').length;

  const recommendations: string[] = [];
  if (revisionNeededTopics.length > 0) {
    recommendations.push(`Prioritize spaced revision on: ${revisionNeededTopics.slice(0, 3).join(', ')}.`);
  }
  if (pendingGoalsCount > 0) {
    recommendations.push(`Clear ${pendingGoalsCount} pending task(s) before taking new quizzes.`);
  }
  if (avgQuizAccuracy >= 75) {
    recommendations.push(`Strong weekly quiz accuracy (${avgQuizAccuracy}%); maintain momentum with timed mock practice.`);
  } else if (recentAttempts.length > 0) {
    recommendations.push(`Review missed quiz explanations to push weekly accuracy (${avgQuizAccuracy}%) above 75%.`);
  }

  const reportNarrative = `Weekly Learning Twin Summary (${weekStartStr} to ${weekEndStr}): Logged ${totalStudyHours} study hours across ${recentCompletedSessions.length} completed session(s) and ${recentAttempts.length} quiz attempt(s) with ${avgQuizAccuracy}% average accuracy. Strongest area: ${strongestSubject}. Focus area: ${weakestSubject}.`;

  const [report] = await db
    .insert(weeklyLearningReports)
    .values({
      userId,
      weekStartDate: weekStartStr,
      weekEndDate: weekEndStr,
      totalStudyHours,
      completedTopicsCount: perfRows.filter(
        (p) => p.classification === 'Strong' || p.classification === 'Good'
      ).length,
      avgQuizAccuracy,
      strongestSubject,
      weakestSubject,
      improvedTopicsJson: improvedTopics,
      revisionNeededTopicsJson: revisionNeededTopics,
      completedGoalsCount,
      pendingGoalsCount,
      recommendationsJson: recommendations,
      reportNarrative,
    })
    .returning();

  return {
    insufficientData: false,
    message: 'Weekly learning report generated from verified activity.',
    report,
  };
}

export async function getAnalysisHistoryForUser(userId: number, limit = 20, offset = 0) {
  return db
    .select()
    .from(learningAnalysisHistory)
    .where(eq(learningAnalysisHistory.userId, userId))
    .orderBy(desc(learningAnalysisHistory.createdAt))
    .limit(limit)
    .offset(offset);
}

export async function getCoachHistoryForUser(userId: number, conversationId?: number) {
  const conversations = await db
    .select()
    .from(learningCoachConversations)
    .where(eq(learningCoachConversations.userId, userId))
    .orderBy(desc(learningCoachConversations.updatedAt))
    .limit(20);

  if (conversations.length === 0) {
    return { conversations: [], activeConversation: null, messages: [] };
  }

  const target =
    (conversationId ? conversations.find((c) => c.id === conversationId) : conversations[0]) ??
    conversations[0];

  const messages = await db
    .select()
    .from(learningCoachMessages)
    .where(eq(learningCoachMessages.conversationId, target.id))
    .orderBy(learningCoachMessages.createdAt);

  return { conversations, activeConversation: target, messages };
}

export async function askLearningCoachForUser(
  userId: number,
  input: { message: string; conversationId?: number }
) {
  const overview = await getLearningTwinOverview(userId);
  const [userRow] = await db.select().from(users).where(eq(users.id, userId));

  let conversationId = input.conversationId;
  if (conversationId) {
    const [existingConv] = await db
      .select()
      .from(learningCoachConversations)
      .where(
        and(
          eq(learningCoachConversations.id, conversationId),
          eq(learningCoachConversations.userId, userId)
        )
      );
    if (!existingConv) conversationId = undefined;
  }

  if (!conversationId) {
    const [conv] = await db
      .insert(learningCoachConversations)
      .values({
        userId,
        title: input.message.slice(0, 64),
      })
      .returning();
    conversationId = conv.id;
  }

  await db.insert(learningCoachMessages).values({
    conversationId,
    role: 'user',
    content: input.message,
  });

  const topWeak = overview.weaknesses.slice(0, 4).map((w) => ({
    subject: w.subjectName,
    topic: w.topicName,
    mastery: w.masteryScore,
    classification: w.classification,
    attempts: w.attemptsCount,
  }));
  const topStrong = overview.strengths.slice(0, 4).map((s) => ({
    subject: s.subjectName,
    topic: s.topicName,
    mastery: s.masteryScore,
    classification: s.classification,
  }));
  const upcomingRevs = overview.upcomingRevisions.slice(0, 4).map((r) => ({
    subject: r.subjectName,
    topic: r.topicName,
    scheduledDate: r.scheduledDate,
  }));

  const referencedSources: Array<{ type: string; label: string; detail?: string }> = [
    {
      type: 'learning_profile',
      label: 'AI Learning Twin Profile',
      detail: `Overall ${overview.profile.overallProgressScore}% | Accuracy ${overview.profile.avgQuizAccuracy}% | Consistency ${overview.profile.learningConsistencyScore}%`,
    },
  ];
  if (topWeak.length > 0) {
    referencedSources.push({
      type: 'weak_topics',
      label: 'Focus Topics',
      detail: topWeak.map((w) => `${w.topic} (${w.mastery}%)`).join(', '),
    });
  }
  if (upcomingRevs.length > 0) {
    referencedSources.push({
      type: 'revisions',
      label: 'Upcoming Spaced Revisions',
      detail: upcomingRevs.map((r) => `${r.topic} on ${r.scheduledDate}`).join(', '),
    });
  }

  let assistantContent = '';
  let suggestedFollowUps = [
    'What should I revise today?',
    'Explain my weakest topic simply',
    'Build a 3-day focus plan from my scores',
  ];

  if (process.env.GEMINI_API_KEY?.trim()) {
    try {
      const contextPayload = {
        studentName: userRow?.displayName ?? 'Student',
        hasActivityData: overview.hasActivityData,
        overallProgressScore: overview.profile.overallProgressScore,
        avgQuizAccuracy: overview.profile.avgQuizAccuracy,
        consistencyScore: overview.profile.learningConsistencyScore,
        totalStudyHours: overview.profile.totalStudyHours,
        strongTopics: topStrong,
        weakOrDevelopingTopics: topWeak,
        upcomingRevisions: upcomingRevs,
      };
      const resp = await generateStructuredContent({
        systemInstruction:
          'You are StudySync AI Learning Twin Coach, a personalized academic mentor. Answer using ONLY the student learning profile JSON provided. Never invent quiz scores or activity that do not exist. If hasActivityData is false, guide the student honestly on starting their first quiz/study plan.',
        contents: `Student context:\n${JSON.stringify(contextPayload)}\n\nStudent question: ${input.message}`,
        responseSchema: {
          type: Type.OBJECT,
          properties: {
            reply: { type: Type.STRING },
            followUps: { type: Type.ARRAY, items: { type: Type.STRING } },
          },
          required: ['reply', 'followUps'],
        },
      });
      const parsed = parseGeminiJson<{ reply: string; followUps: string[] }>(resp.text);
      assistantContent = parsed.reply;
      if (Array.isArray(parsed.followUps) && parsed.followUps.length > 0) {
        suggestedFollowUps = parsed.followUps.slice(0, 3);
      }
    } catch (err) {
      console.warn('Gemini coach fallback to deterministic grounded reply:', err);
    }
  }

  if (!assistantContent) {
    if (!overview.hasActivityData) {
      assistantContent =
        'You do not have enough recorded quizzes, study sessions, or syllabus progress yet for me to evaluate strengths and weaknesses. Start by taking a short diagnostic quiz or adding an exam syllabus so I can tailor your study plan.';
    } else {
      const weakSummary =
        topWeak.length > 0
          ? `Your highest-priority focus topics right now are ${topWeak
              .map((w) => `${w.topic} (${w.subject}, ${w.mastery}% mastery — ${w.classification})`)
              .join('; ')}.`
          : 'You currently have no topics flagged as weak.';
      const strongSummary =
        topStrong.length > 0
          ? ` Your strongest topics include ${topStrong
              .map((s) => `${s.topic} (${s.mastery}%)`)
              .join(', ')}.`
          : '';
      const revSummary =
        upcomingRevs.length > 0
          ? ` You have ${upcomingRevs.length} spaced revision session(s) queued, starting with ${upcomingRevs[0].topic} on ${upcomingRevs[0].scheduledDate}.`
          : '';
      assistantContent = `Based on your Learning Twin profile (Overall Progress: ${overview.profile.overallProgressScore}%, Avg Quiz Accuracy: ${overview.profile.avgQuizAccuracy}%, Consistency: ${overview.profile.learningConsistencyScore}%): ${weakSummary}${strongSummary}${revSummary}`;
    }
  }

  const [assistantMessage] = await db
    .insert(learningCoachMessages)
    .values({
      conversationId,
      role: 'assistant',
      content: assistantContent,
      suggestedFollowUpsJson: suggestedFollowUps,
      referencedSourcesJson: referencedSources,
    })
    .returning();

  await db
    .update(learningCoachConversations)
    .set({ updatedAt: new Date() })
    .where(eq(learningCoachConversations.id, conversationId));

  return {
    conversationId,
    assistantMessage,
    referencedSources,
    suggestedFollowUps,
  };
}
