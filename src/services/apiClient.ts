import { authFetch } from '../lib/firebase';
import type {
  AdaptiveAnalysisResult,
  AdminAutomationRunItem,
  AdminOverview,
  AnalyticsOverview,
  AnnouncementItem,
  AssignmentItem,
  AttendanceRecordItem,
  AttendanceSubjectItem,
  AutomationDashboardData,
  AutomationPreferencesItem,
  AutomationRuleItem,
  CareerProfileItem,
  CodingLanguage,
  CodingMode,
  CodingQuestionItem,
  CodingSessionItem,
  ConversationItem,
  DbUser,
  DocumentItem,
  EnrollmentItem,
  ExamSyllabusItem,
  ExamTopicItem,
  FacultyOverview,
  GamificationOverview,
  MockTestAttemptItem,
  MockTestItem,
  NotificationItem,
  QuizAttemptItem,
  QuizItem,
  QuizResponseItem,
  ResumeAnalysisItem,
  RevisionQueueItem,
  StudyPlanItem,
  StudySessionItem,
  SubjectItem,
  SummaryIntelligenceItem,
  TaskItem,
  UserRole,
  VoiceLogItem,
  WeeklyReportItem,
} from '../types';

export const apiClient = {
  // Auth & User Context
  getMe: () =>
    authFetch<{
      user: DbUser;
      enrollments: EnrollmentItem[];
      subjects: SubjectItem[];
      announcements: AnnouncementItem[];
    }>('/api/auth/me'),

  seedDemo: () => authFetch<{ ok: boolean; message: string }>('/api/auth/seed-demo', { method: 'POST' }),

  updateProfile: (payload: {
    displayName: string;
    branch: string;
    semester: string;
    college: string;
    dailyStudyGoalHours: number;
  }) =>
    authFetch<{ user: DbUser }>('/api/users/profile', {
      method: 'PATCH',
      body: JSON.stringify(payload),
    }),

  upsertEnrollment: (payload: { subjectId: number; examDate: string; targetGrade?: string }) =>
    authFetch<{ enrollment: unknown }>('/api/users/enrollments', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  deleteEnrollment: (subjectId: number) =>
    authFetch<{ ok: boolean }>(`/api/users/enrollments/${subjectId}`, { method: 'DELETE' }),

  // Documents & RAG
  listDocuments: () => authFetch<{ documents: DocumentItem[] }>('/api/documents'),

  uploadDocument: (formData: FormData) =>
    authFetch<{ document: DocumentItem; chunkCount: number }>('/api/documents/upload', {
      method: 'POST',
      body: formData,
    }),

  searchDocument: (documentId: number, query: string) =>
    authFetch<{ matches: Array<{ chunkId: number; pageNumber: number; content: string }> }>(
      `/api/documents/${documentId}/search?q=${encodeURIComponent(query)}`
    ),

  deleteDocument: (documentId: number) =>
    authFetch<{ ok: boolean }>(`/api/documents/${documentId}`, { method: 'DELETE' }),

  listConversations: () => authFetch<{ conversations: ConversationItem[] }>('/api/ai/chat/conversations'),

  sendRagChat: (payload: {
    conversationId?: number | null;
    documentId?: number | null;
    subjectId?: number | null;
    question: string;
  }) =>
    authFetch<{
      conversationId: number;
      message: ConversationItem['messages'][number];
      followUpQuestions: string[];
    }>('/api/ai/chat', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  deleteConversation: (conversationId: number) =>
    authFetch<{ ok: boolean }>(`/api/ai/chat/${conversationId}`, { method: 'DELETE' }),

  // PDF Intelligence Summaries
  listSummaries: () => authFetch<{ summaries: SummaryIntelligenceItem[] }>('/api/ai/summarize'),

  generateSummary: (documentId: number) =>
    authFetch<{ summary: SummaryIntelligenceItem }>(`/api/ai/summarize/${documentId}`, {
      method: 'POST',
    }),

  // Quizzes
  listQuizzes: () => authFetch<{ quizzes: QuizItem[] }>('/api/ai/quiz'),

  generateQuiz: (payload: {
    subjectId?: number | null;
    subjectName: string;
    topic: string;
    difficulty: 'easy' | 'medium' | 'hard';
    questionCount: number;
    timeLimitMinutes: number;
  }) =>
    authFetch<{ quiz: QuizItem }>('/api/ai/quiz/generate', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  submitQuiz: (
    attemptId: number,
    payload: {
      answers: Array<{ questionId: number; selectedIndex: number }>;
      timeTakenSeconds: number;
    }
  ) =>
    authFetch<{ attempt: QuizAttemptItem; responses: QuizResponseItem[] }>(
      `/api/ai/quiz/${attemptId}/submit`,
      {
        method: 'POST',
        body: JSON.stringify(payload),
      }
    ),

  deleteQuiz: (quizId: number) =>
    authFetch<{ ok: boolean }>(`/api/ai/quiz/${quizId}`, { method: 'DELETE' }),

  // Study Plans
  listStudyPlans: () => authFetch<{ studyPlans: StudyPlanItem[] }>('/api/study-plans'),

  generateStudyPlan: (payload: {
    title: string;
    dailyHours: number;
    daysCount: number;
    focusNotes?: string;
    subjectsInput: Array<{
      subjectName: string;
      examDate: string;
      difficulty: 'easy' | 'medium' | 'hard';
      pendingTopics?: string;
    }>;
  }) =>
    authFetch<{ studyPlan: StudyPlanItem }>('/api/study-plans/generate', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  updateStudySession: (
    sessionId: number,
    payload: {
      completed?: boolean;
      actualHours?: number;
      topic?: string;
      durationHours?: number;
      notes?: string;
    }
  ) =>
    authFetch<{ session: StudySessionItem }>(`/api/study-plans/sessions/${sessionId}`, {
      method: 'PATCH',
      body: JSON.stringify(payload),
    }),

  addStudySession: (
    planId: number,
    payload: {
      subjectName: string;
      dayLabel: string;
      sessionDate: string;
      topic: string;
      durationHours: number;
      notes?: string;
    }
  ) =>
    authFetch<{ session: StudySessionItem }>(`/api/study-plans/${planId}/sessions`, {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  deleteStudyPlan: (planId: number) =>
    authFetch<{ ok: boolean }>(`/api/study-plans/${planId}`, { method: 'DELETE' }),

  // Tasks & Assignments
  listTasks: () => authFetch<{ tasks: TaskItem[] }>('/api/tasks'),

  createTask: (payload: {
    title: string;
    subjectId?: number | null;
    subjectName: string;
    description?: string;
    dueDate: string;
    priority: 'low' | 'medium' | 'high';
  }) =>
    authFetch<{ task: TaskItem }>('/api/tasks', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  updateTask: (
    taskId: number,
    payload: Partial<{
      title: string;
      subjectName: string;
      description: string;
      dueDate: string;
      priority: 'low' | 'medium' | 'high';
      status: 'pending' | 'completed';
    }>
  ) =>
    authFetch<{ task: TaskItem }>(`/api/tasks/${taskId}`, {
      method: 'PATCH',
      body: JSON.stringify(payload),
    }),

  deleteTask: (taskId: number) =>
    authFetch<{ ok: boolean }>(`/api/tasks/${taskId}`, { method: 'DELETE' }),

  listAssignments: () => authFetch<{ assignments: AssignmentItem[] }>('/api/assignments'),

  // Analytics & Adaptive Engine
  getAdaptiveAnalysis: () => authFetch<AdaptiveAnalysisResult>('/api/analytics/adaptive'),

  getAnalyticsOverview: () => authFetch<AnalyticsOverview>('/api/analytics/overview'),

  logStudyHours: (payload: { subjectName: string; hours: number; notes?: string }) =>
    authFetch<{ log: unknown }>('/api/analytics/log-study', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  // Notifications & Automation
  listNotifications: () => authFetch<{ notifications: NotificationItem[] }>('/api/notifications'),

  markNotificationRead: (id: number) =>
    authFetch<{ notification: NotificationItem }>(`/api/notifications/${id}/read`, {
      method: 'PATCH',
    }),

  markAllNotificationsRead: () =>
    authFetch<{ ok: boolean }>('/api/notifications/mark-all-read', { method: 'POST' }),

  runAutomation: () =>
    authFetch<{ createdCount: number }>('/api/notifications/run-automation', { method: 'POST' }),

  // Faculty Panel
  getFacultyOverview: () => authFetch<FacultyOverview>('/api/faculty/overview'),

  createFacultyAssignment: (payload: {
    subjectId: number;
    title: string;
    description?: string;
    dueDate: string;
    maxMarks: number;
  }) =>
    authFetch<{ assignment: unknown; notifiedStudents: number }>('/api/faculty/assignments', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  publishAnnouncement: (payload: {
    subjectId?: number | null;
    title: string;
    body: string;
    audience: 'all' | 'students' | 'faculty';
  }) =>
    authFetch<{ announcement: AnnouncementItem }>('/api/faculty/announcements', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  uploadCourseNotes: (formData: FormData) =>
    authFetch<{ document: DocumentItem; chunkCount: number }>('/api/faculty/notes', {
      method: 'POST',
      body: formData,
    }),

  // Admin Panel
  getAdminOverview: () => authFetch<AdminOverview>('/api/admin/overview'),

  updateUserRole: (userId: number, roleName: UserRole) =>
    authFetch<{ user: DbUser }>(`/api/admin/users/${userId}/role`, {
      method: 'PATCH',
      body: JSON.stringify({ roleName }),
    }),

  updateUserStatus: (userId: number, isActive: boolean) =>
    authFetch<{ user: DbUser }>(`/api/admin/users/${userId}/status`, {
      method: 'PATCH',
      body: JSON.stringify({ isActive }),
    }),

  createSubject: (payload: {
    code: string;
    name: string;
    semester: string;
    credits: number;
    difficulty: 'easy' | 'medium' | 'hard';
    facultyUserId?: number | null;
    description?: string;
  }) =>
    authFetch<{ subject: SubjectItem }>('/api/admin/subjects', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  deleteAnnouncement: (id: number) =>
    authFetch<{ ok: boolean }>(`/api/admin/announcements/${id}`, { method: 'DELETE' }),

  // Intelligent Automation Engine
  getAutomationDashboard: () =>
    authFetch<AutomationDashboardData>('/api/automation/dashboard'),

  createAutomationRule: (payload: {
    name: string;
    description?: string;
    triggerType: string;
    conditionField: string;
    conditionOperator: 'lt' | 'lte' | 'eq';
    conditionValue: string;
    actionType: string;
    scheduleCron?: string;
    enabled?: boolean;
  }) =>
    authFetch<{ rule: AutomationRuleItem }>('/api/automation/rules', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  updateAutomationRule: (
    ruleId: number,
    payload: Partial<{
      name: string;
      description: string;
      enabled: boolean;
      conditionValue: string;
    }>
  ) =>
    authFetch<{ rule: AutomationRuleItem }>(`/api/automation/rules/${ruleId}`, {
      method: 'PATCH',
      body: JSON.stringify(payload),
    }),

  deleteAutomationRule: (ruleId: number) =>
    authFetch<{ ok: boolean }>(`/api/automation/rules/${ruleId}`, { method: 'DELETE' }),

  executeAutomationRule: (ruleId: number) =>
    authFetch<{
      result: { executed: number; completed: number; failed: number; skipped: number };
    }>(`/api/automation/rules/${ruleId}/execute`, { method: 'POST' }),

  runAutomationCycle: () =>
    authFetch<{ executed: number; completed: number; failed: number; skipped: number }>(
      '/api/automation/run-cycle',
      { method: 'POST' }
    ),

  updateAutomationPreferences: (
    payload: Partial<{
      autoScheduleEnabled: boolean;
      deadlineReminderDaysJson: number[];
      customReminderDays: number;
      autoQuizEnabled: boolean;
      quizFrequencyDays: number;
      weakTopicThreshold: number;
      weeklyReportEnabled: boolean;
      autoPdfIntelligence: boolean;
      attendanceThreshold: number;
    }>
  ) =>
    authFetch<{ preferences: AutomationPreferencesItem }>('/api/automation/preferences', {
      method: 'PATCH',
      body: JSON.stringify(payload),
    }),

  generateWeeklyReport: () =>
    authFetch<{ report: WeeklyReportItem }>('/api/automation/reports/generate', {
      method: 'POST',
    }),

  recalculateStudySchedule: () =>
    authFetch<{ studyPlanId: number; sessionCount: number; title: string }>(
      '/api/automation/schedules/recalculate',
      { method: 'POST' }
    ),

  generateWeakTopicQuiz: () =>
    authFetch<{ quizId: number; subjectName: string; topic: string; questionCount: number }>(
      '/api/automation/quizzes/generate-weak',
      { method: 'POST' }
    ),

  updateRevisionStatus: (
    id: number,
    status: 'pending' | 'in_progress' | 'completed'
  ) =>
    authFetch<{ revision: RevisionQueueItem }>(`/api/automation/revisions/${id}`, {
      method: 'PATCH',
      body: JSON.stringify({ status }),
    }),

  getAdminAutomationRuns: () =>
    authFetch<{ runs: AdminAutomationRunItem[] }>('/api/automation/admin/runs'),

  // Module 1: AI Coding Assistant
  getCodingOverview: () =>
    authFetch<{ sessions: CodingSessionItem[]; questions: CodingQuestionItem[] }>(
      '/api/coding/overview'
    ),

  analyzeCode: (payload: {
    language: CodingLanguage;
    mode: CodingMode;
    title?: string;
    codeSnippet?: string;
    prompt?: string;
  }) =>
    authFetch<{ session: CodingSessionItem }>('/api/coding/analyze', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  generateCodingPractice: (payload: {
    language: CodingLanguage;
    topic: string;
    difficulty: 'easy' | 'medium' | 'hard';
  }) =>
    authFetch<{ question: CodingQuestionItem }>('/api/coding/practice/generate', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  toggleCodingPracticeComplete: (id: number) =>
    authFetch<{ question: CodingQuestionItem }>(`/api/coding/practice/${id}/complete`, {
      method: 'PATCH',
    }),

  deleteCodingSession: (id: number) =>
    authFetch<{ ok: boolean }>(`/api/coding/sessions/${id}`, { method: 'DELETE' }),

  deleteCodingPractice: (id: number) =>
    authFetch<{ ok: boolean }>(`/api/coding/practice/${id}`, { method: 'DELETE' }),

  // Module 4: AI Voice Assistant
  getVoiceLogs: () => authFetch<{ logs: VoiceLogItem[] }>('/api/voice/logs'),

  askVoiceAssistant: (payload: {
    transcript: string;
    inputMode: 'voice' | 'text';
    ttsUsed: boolean;
    subjectName?: string;
  }) =>
    authFetch<{ log: VoiceLogItem }>('/api/voice/ask', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  // Module 2: AI Career & Resume Assistant
  getCareerOverview: () =>
    authFetch<{ profile: CareerProfileItem; resumes: ResumeAnalysisItem[] }>('/api/career/overview'),

  uploadResume: (formData: FormData) =>
    authFetch<{ resume: ResumeAnalysisItem }>('/api/career/resume/upload', {
      method: 'POST',
      body: formData,
    }),

  generateCareerRoadmap: (payload: {
    targetRole: string;
    careerInterests: string[];
    currentSkills: string[];
  }) =>
    authFetch<{ profile: CareerProfileItem }>('/api/career/roadmap', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  // Module 3: Smart Attendance Management
  getAttendanceOverview: () =>
    authFetch<{
      subjects: AttendanceSubjectItem[];
      records: AttendanceRecordItem[];
      overallPercentage: number;
      shortageCount: number;
      attendanceThreshold: number;
    }>('/api/attendance/overview'),

  createAttendanceSubject: (payload: {
    code: string;
    name: string;
    subjectId?: number | null;
    targetPercentage: number;
  }) =>
    authFetch<{ subject: AttendanceSubjectItem }>('/api/attendance/subjects', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  createAttendanceRecord: (payload: {
    attendanceSubjectId: number;
    sessionDate: string;
    status: 'present' | 'absent';
    sourceType?: 'manual' | 'verified';
    notes?: string;
  }) =>
    authFetch<{ record: AttendanceRecordItem; stats: unknown }>('/api/attendance/records', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  updateAttendanceRecord: (
    id: number,
    payload: Partial<{
      status: 'present' | 'absent';
      sessionDate: string;
      sourceType: 'manual' | 'verified';
      notes: string;
    }>
  ) =>
    authFetch<{ record: AttendanceRecordItem }>(`/api/attendance/records/${id}`, {
      method: 'PATCH',
      body: JSON.stringify(payload),
    }),

  deleteAttendanceSubject: (id: number) =>
    authFetch<{ ok: boolean }>(`/api/attendance/subjects/${id}`, { method: 'DELETE' }),

  deleteAttendanceRecord: (id: number) =>
    authFetch<{ ok: boolean }>(`/api/attendance/records/${id}`, { method: 'DELETE' }),

  // Module 5: Gamification & Student Engagement
  getGamificationOverview: () => authFetch<GamificationOverview>('/api/gamification/overview'),

  updateWeeklyGoal: (weeklyGoalPoints: number) =>
    authFetch<{ streak: GamificationOverview['streak'] }>('/api/gamification/weekly-goal', {
      method: 'PATCH',
      body: JSON.stringify({ weeklyGoalPoints }),
    }),

  // Module 6: AI Exam Preparation Mode
  getExamPrepOverview: () =>
    authFetch<{
      syllabi: ExamSyllabusItem[];
      mockTests: MockTestItem[];
      attempts: MockTestAttemptItem[];
    }>('/api/exam-prep/overview'),

  createExamSyllabus: (payload: {
    subjectId?: number | null;
    subjectName: string;
    examDate?: string;
    targetScore: number;
    topicsRaw: string;
  }) =>
    authFetch<{ syllabus: ExamSyllabusItem }>('/api/exam-prep/syllabi', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  updateExamTopic: (
    id: number,
    payload: Partial<{
      completed: boolean;
      isImportant: boolean;
      weightage: 'low' | 'medium' | 'high';
    }>
  ) =>
    authFetch<{ topic: ExamTopicItem; syllabus: ExamSyllabusItem }>(
      `/api/exam-prep/topics/${id}`,
      {
        method: 'PATCH',
        body: JSON.stringify(payload),
      }
    ),

  generateExamAiPlan: (syllabusId: number) =>
    authFetch<{ syllabus: ExamSyllabusItem }>(`/api/exam-prep/syllabi/${syllabusId}/ai-plan`, {
      method: 'POST',
    }),

  generateMockTest: (payload: {
    syllabusId: number;
    questionCount: number;
    durationMinutes: number;
  }) =>
    authFetch<{ mockTest: MockTestItem }>('/api/exam-prep/mock-tests/generate', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  submitMockTest: (
    mockTestId: number,
    payload: {
      answers: Array<{ questionIndex: number; selectedIndex: number }>;
      timeTakenSeconds: number;
    }
  ) =>
    authFetch<{ attempt: MockTestAttemptItem }>(
      `/api/exam-prep/mock-tests/${mockTestId}/submit`,
      {
        method: 'POST',
        body: JSON.stringify(payload),
      }
    ),

  deleteExamSyllabus: (id: number) =>
    authFetch<{ ok: boolean }>(`/api/exam-prep/syllabi/${id}`, { method: 'DELETE' }),
};
