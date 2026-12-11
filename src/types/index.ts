export type UserRole = 'student' | 'faculty' | 'admin';

export interface DbUser {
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

export interface SubjectItem {
  id: number;
  code: string;
  name: string;
  semester: string;
  credits: number;
  difficulty: 'easy' | 'medium' | 'hard' | string;
  facultyUserId: number | null;
  description: string;
}

export interface EnrollmentItem {
  id: number;
  subjectId: number;
  examDate: string;
  targetGrade: string;
  code: string;
  name: string;
  difficulty: string;
  credits: number;
}

export interface AnnouncementItem {
  id: number;
  subjectId: number | null;
  authorUserId: number;
  title: string;
  body: string;
  audience: 'all' | 'students' | 'faculty' | string;
  createdAt: string;
}

export interface DocumentItem {
  id: number;
  userId: number;
  subjectId: number | null;
  title: string;
  fileName: string;
  fileSizeBytes: number;
  pageCount: number;
  scope: 'private' | 'course_resource' | string;
  createdAt: string;
  subjectName?: string | null;
}

export interface RagCitation {
  documentId: number;
  documentTitle: string;
  pageNumber: number;
  similarity: number;
  snippet: string;
}

export interface ChatMessageItem {
  id: number;
  conversationId: number;
  role: 'user' | 'assistant';
  content: string;
  citationsJson: RagCitation[];
  sufficientContext: boolean;
  createdAt: string;
}

export interface ConversationItem {
  id: number;
  userId: number;
  subjectId: number | null;
  title: string;
  mode: string;
  createdAt: string;
  updatedAt: string;
  messages: ChatMessageItem[];
}

export interface SummaryIntelligenceItem {
  id: number;
  documentId: number;
  documentTitle: string;
  fileName: string;
  pageCount: number;
  chapterSummariesJson: Array<{ chapter: string; summary: string }>;
  importantTopicsJson: string[];
  keyDefinitionsJson: Array<{ term: string; definition: string }>;
  revisionNotes: string;
  qaSetJson: Array<{ question: string; answer: string }>;
  importantConceptsJson: string[];
  createdAt: string;
}

export interface QuizQuestionItem {
  id: number;
  quizId: number;
  questionIndex: number;
  questionText: string;
  optionsJson: string[];
  correctIndex: number;
  explanation: string;
}

export interface QuizAttemptItem {
  id: number;
  quizId: number;
  userId: number;
  score: number;
  totalQuestions: number;
  percentage: number;
  timeTakenSeconds: number;
  status: 'in_progress' | 'completed';
  startedAt: string;
  completedAt: string | null;
}

export interface QuizResponseItem {
  id?: number;
  attemptId?: number;
  questionId: number;
  selectedIndex: number;
  isCorrect: boolean;
}

export interface QuizItem {
  id: number;
  userId: number;
  subjectId: number | null;
  subjectName: string;
  topic: string;
  difficulty: 'easy' | 'medium' | 'hard' | string;
  totalQuestions: number;
  timeLimitMinutes: number;
  createdAt: string;
  questions: QuizQuestionItem[];
  latestAttempt: QuizAttemptItem | null;
  responses: QuizResponseItem[];
}

export interface StudySessionItem {
  id: number;
  studyPlanId: number;
  subjectId: number | null;
  subjectName: string;
  dayLabel: string;
  sessionDate: string;
  topic: string;
  durationHours: number;
  actualHours: number;
  sessionType: string;
  breakSuggestion: string;
  priorityRank: number;
  completed: boolean;
  notes: string;
}

export interface StudyPlanItem {
  id: number;
  userId: number;
  title: string;
  dailyHours: number;
  daysCount: number;
  focusNotes: string;
  createdAt: string;
  sessions: StudySessionItem[];
}

export interface TaskItem {
  id: number;
  userId: number;
  subjectId: number | null;
  assignmentId: number | null;
  subjectName: string;
  title: string;
  description: string;
  dueDate: string;
  priority: 'low' | 'medium' | 'high';
  status: 'pending' | 'completed';
  createdAt: string;
}

export interface AssignmentItem {
  id: number;
  subjectId: number;
  title: string;
  description: string;
  dueDate: string;
  maxMarks: number;
  createdAt: string;
  subjectName: string;
  subjectCode: string;
}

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

export interface AnalyticsOverview {
  kpis: {
    totalSubjects: number;
    totalDocuments: number;
    pendingTasks: number;
    completedTasks: number;
    weeklyStudyHours: number;
    avgQuizScore: number;
    completedQuizzes: number;
  };
  weeklyStudy: Array<{ date: string; day: string; hours: number }>;
  quizTrend: Array<{
    topic: string;
    subject: string;
    percentage: number;
    score: number;
    totalQuestions: number;
  }>;
  taskBreakdown: Array<{ name: string; value: number }>;
  subjectPerformance: Array<{
    subject: string;
    subjectName: string;
    avgQuizScore: number;
    priorityScore: number;
    studyHours: number;
    tier: string;
  }>;
  recentActivities: Array<{
    id: number;
    actionType: string;
    entityType: string;
    summary: string;
    hoursLogged: number;
    createdAt: string;
  }>;
  adaptive: AdaptiveAnalysisResult;
  attendance?: {
    avgPercentage: number;
    totalSubjects: number;
    shortageSubjectsCount: number;
    subjectSummaries: Array<{
      id: number;
      subjectName: string;
      subjectCode: string;
      targetPercentage: number;
      totalClasses: number;
      attendedClasses: number;
      absentClasses: number;
      manualCount: number;
      verifiedCount: number;
      percentage: number;
      shortage: boolean;
      classesNeeded: number;
    }>;
  };
  gamification?: {
    totalPoints: number;
    level: number;
    currentStreak: number;
    longestStreak: number;
    weeklyPoints: number;
    weeklyGoalPoints: number;
    badgesUnlockedCount: number;
    totalBadgesCount: number;
  };
  career?: {
    targetRole: string;
    matchScore: number;
    skillsCount: number;
    missingSkillsCount: number;
    resumesCount: number;
  };
  coding?: {
    sessionsCount: number;
    practiceTotal: number;
    practiceSolved: number;
    recentLanguage: string | null;
  };
  examPrep?: {
    syllabiCount: number;
    avgReadinessScore: number;
    nearestExam: {
      subjectName: string;
      examDate: string;
      readinessScore: number;
    } | null;
  };
  recentAutomationRuns?: AutomationRunItem[];
}

export interface NotificationItem {
  id: number;
  userId: number;
  category: 'deadline' | 'study_plan' | 'weekly_summary' | 'revision' | 'system' | string;
  title: string;
  message: string;
  isRead: boolean;
  createdAt: string;
}

export interface FacultyOverview {
  subjects: SubjectItem[];
  courseNotes: Array<{
    id: number;
    title: string;
    fileName: string;
    pageCount: number;
    subjectId: number | null;
    createdAt: string;
  }>;
  assignments: Array<{
    id: number;
    subjectId: number;
    title: string;
    description: string;
    dueDate: string;
    maxMarks: number;
    createdAt: string;
  }>;
  announcements: AnnouncementItem[];
}

export interface AdminOverview {
  stats: {
    totalUsers: number;
    totalStudents: number;
    totalFaculty: number;
    totalAdmins: number;
    totalDocuments: number;
    totalSubjects: number;
  };
  users: DbUser[];
  roles: Array<{ id: number; name: string; description: string }>;
  subjects: SubjectItem[];
  documents: Array<{
    id: number;
    title: string;
    fileName: string;
    scope: string;
    pageCount: number;
    userId: number;
    createdAt: string;
  }>;
  announcements: AnnouncementItem[];
  recentActivity: Array<{
    id: number;
    userId: number;
    actionType: string;
    entityType: string;
    summary: string;
    hoursLogged: number;
    createdAt: string;
  }>;
}

export interface AutomationPreferencesItem {
  id: number;
  userId: number;
  autoScheduleEnabled: boolean;
  deadlineReminderDaysJson: number[];
  customReminderDays: number;
  autoQuizEnabled: boolean;
  quizFrequencyDays: number;
  weakTopicThreshold: number;
  weeklyReportEnabled: boolean;
  autoPdfIntelligence: boolean;
  attendanceThreshold?: number;
  updatedAt: string;
}

export interface AutomationRuleItem {
  id: number;
  userId: number;
  name: string;
  description: string;
  triggerType: string;
  conditionField: string;
  conditionOperator: string;
  conditionValue: string;
  actionType: string;
  actionConfigJson: Record<string, unknown>;
  enabled: boolean;
  scheduleCron: string;
  nextRunAt: string | null;
  lastRunAt: string | null;
  runCount: number;
  createdAt: string;
  updatedAt: string;
}

export interface AutomationRunItem {
  id: number;
  userId: number;
  ruleId: number | null;
  ruleName: string;
  triggerType: string;
  status: 'completed' | 'failed' | 'skipped_duplicate' | string;
  idempotencyKey: string;
  attemptCount: number;
  inputSummary: string;
  outputSummary: string;
  errorMessage: string;
  durationMs: number;
  executedAt: string;
}

export interface WeeklyReportItem {
  id: number;
  userId: number;
  weekStartDate: string;
  weekEndDate: string;
  avgQuizScore: number;
  totalStudyHours: number;
  tasksCompleted: number;
  tasksPending: number;
  weakTopicsJson: string[];
  aiRecommendations: string;
  reportSummary: string;
  createdAt: string;
}

export interface RevisionQueueItem {
  id: number;
  userId: number;
  subjectId: number | null;
  subjectName: string;
  topic: string;
  latestScore: number;
  failureStreak: number;
  priorityScore: number;
  status: 'pending' | 'in_progress' | 'completed';
  sourceQuizId: number | null;
  createdAt: string;
  updatedAt: string;
}

export interface AutomationDashboardData {
  preferences: AutomationPreferencesItem;
  rules: AutomationRuleItem[];
  runs: AutomationRunItem[];
  stats: {
    activeRules: number;
    totalRules: number;
    completedRuns: number;
    failedRuns: number;
    pendingRevisions: number;
  };
  upcomingActions: Array<{
    ruleId: number;
    ruleName: string;
    triggerType: string;
    actionType: string;
    scheduleCron: string;
    mode: string;
    nextRunAt: string | null;
    lastRunAt: string | null;
  }>;
  weeklyReports: WeeklyReportItem[];
  revisionQueue: RevisionQueueItem[];
}

export interface AdminAutomationRunItem {
  id: number;
  userId: number;
  userName: string;
  userEmail: string;
  ruleName: string;
  triggerType: string;
  status: string;
  attemptCount: number;
  outputSummary: string;
  errorMessage: string;
  durationMs: number;
  executedAt: string;
}

export type CodingLanguage = 'c' | 'cpp' | 'python' | 'java' | 'javascript';
export type CodingMode = 'explain' | 'debug' | 'optimize' | 'concept';

export interface CodingSessionItem {
  id: number;
  userId: number;
  language: CodingLanguage;
  mode: CodingMode;
  title: string;
  codeSnippet: string;
  prompt: string;
  aiResponseJson: {
    summary: string;
    explanation: string;
    issues: string[];
    optimizedCode: string;
    complexity: string;
    stepByStep: string[];
  };
  createdAt: string;
}

export interface CodingQuestionItem {
  id: number;
  userId: number;
  language: CodingLanguage;
  topic: string;
  difficulty: 'easy' | 'medium' | 'hard';
  title: string;
  problemStatement: string;
  constraintsText: string;
  sampleInput: string;
  sampleOutput: string;
  hint: string;
  solutionCode: string;
  stepByStepExplanation: string;
  completed: boolean;
  createdAt: string;
}

export interface VoiceLogItem {
  id: number;
  userId: number;
  transcript: string;
  aiResponse: string;
  inputMode: 'voice' | 'text';
  ttsUsed: boolean;
  subjectName: string;
  createdAt: string;
}

export interface ResumeAnalysisItem {
  id: number;
  userId: number;
  fileName: string;
  fileSizeBytes: number;
  extractedText: string;
  parsedProfileJson: {
    headline?: string;
    skills: string[];
    education: string[];
    projects: string[];
    experience: string[];
  };
  targetRole: string;
  missingSkillsJson: string[];
  recommendationsJson: string[];
  matchScore: number;
  createdAt: string;
}

export interface CareerProfileItem {
  id: number;
  userId: number;
  targetRole: string;
  careerInterestsJson: string[];
  currentSkillsJson: string[];
  missingSkillsJson: string[];
  roadmapJson: Array<{
    phase: string;
    title: string;
    duration: string;
    tasks: string[];
    resources: string[];
  }>;
  interviewPrepJson: {
    technicalQuestions: Array<{ question: string; topic: string; guidance: string }>;
    hrQuestions: Array<{ question: string; guidance: string }>;
    internshipTips: string[];
  };
  updatedAt: string;
}

export interface AttendanceSubjectItem {
  id: number;
  userId: number;
  subjectId: number | null;
  code: string;
  name: string;
  targetPercentage: number;
  sourceType: 'manual' | 'verified';
  totalClasses: number;
  attendedClasses: number;
  absentClasses: number;
  manualCount: number;
  verifiedCount: number;
  percentage: number;
  shortage: boolean;
  classesNeeded: number;
  createdAt: string;
}

export interface AttendanceRecordItem {
  id: number;
  userId: number;
  attendanceSubjectId: number;
  sessionDate: string;
  status: 'present' | 'absent';
  sourceType: 'manual' | 'verified';
  verifiedByUserId: number | null;
  notes: string;
  createdAt: string;
}

export interface GamificationOverview {
  streak: {
    id: number;
    userId: number;
    currentStreak: number;
    longestStreak: number;
    lastActiveDate: string;
    weeklyGoalPoints: number;
    totalPoints: number;
    level: number;
    weeklyPoints: number;
    nextLevelThreshold: number;
    levelProgressPct: number;
  };
  pointHistory: Array<{
    id: number;
    points: number;
    eventType: string;
    referenceKey: string;
    description: string;
    createdAt: string;
  }>;
  badges: Array<{
    badgeKey: string;
    title: string;
    description: string;
    category: string;
    pointsBonus: number;
    unlocked: boolean;
    earnedAt: string | null;
  }>;
  leaderboard: Array<{
    userId: number;
    displayName: string;
    branch: string;
    totalPoints: number;
    level: number;
    currentStreak: number;
  }>;
}

export interface ExamTopicItem {
  id: number;
  syllabusId: number;
  userId: number;
  unitName: string;
  topicName: string;
  weightage: 'low' | 'medium' | 'high';
  isImportant: boolean;
  completed: boolean;
}

export interface ExamSyllabusItem {
  id: number;
  userId: number;
  subjectId: number | null;
  subjectName: string;
  examDate: string;
  targetScore: number;
  readinessScore: number;
  readinessSummary: string;
  importantTopicsJson: string[];
  revisionPlanJson: Array<{
    day: string;
    focusTopics: string[];
    strategy: string;
    hours: number;
  }>;
  topics: ExamTopicItem[];
  createdAt: string;
}

export interface MockTestItem {
  id: number;
  userId: number;
  syllabusId: number | null;
  subjectId: number | null;
  subjectName: string;
  title: string;
  durationMinutes: number;
  totalQuestions: number;
  questionsJson: Array<{
    index: number;
    topic: string;
    questionText: string;
    options: string[];
    correctIndex: number;
    explanation: string;
  }>;
  createdAt: string;
}

export interface MockTestAttemptItem {
  id: number;
  mockTestId: number;
  userId: number;
  score: number;
  totalQuestions: number;
  percentage: number;
  timeTakenSeconds: number;
  answersJson: Array<{ questionIndex: number; selectedIndex: number; isCorrect: boolean }>;
  weakTopicsJson: string[];
  completedAt: string;
}


