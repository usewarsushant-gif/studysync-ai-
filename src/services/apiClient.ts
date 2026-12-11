import { authFetch } from '../lib/api';
import { guestStore } from '../lib/guestStore';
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

let serverDbCheckPromise: Promise<boolean> | null = null;

export async function isServerDatabaseConfigured(): Promise<boolean> {
  if (!serverDbCheckPromise) {
    serverDbCheckPromise = authFetch<{ databaseConfigured?: boolean }>('/api/health')
      .then((res) => Boolean(res.databaseConfigured))
      .catch(() => {
        serverDbCheckPromise = null;
        return false;
      });
  }
  return serverDbCheckPromise;
}

export function resetServerDatabaseCheck(): void {
  serverDbCheckPromise = null;
}

async function withStorageMode<T>(
  serverFn: () => Promise<T>,
  guestFn: () => Promise<T>
): Promise<T> {
  const useServerDb = await isServerDatabaseConfigured();
  return useServerDb ? serverFn() : guestFn();
}

export const apiClient = {
  // Auth & User Context
  getMe: () =>
    withStorageMode(
      () =>
        authFetch<{
          user: DbUser;
          enrollments: EnrollmentItem[];
          subjects: SubjectItem[];
          announcements: AnnouncementItem[];
        }>('/api/auth/me'),
      () => guestStore.getMe()
    ),

  seedDemo: () =>
    withStorageMode(
      () => authFetch<{ ok: boolean; message: string }>('/api/auth/seed-demo', { method: 'POST' }),
      () => guestStore.seedDemo()
    ),

  updateProfile: (payload: {
    displayName: string;
    branch: string;
    semester: string;
    college: string;
    dailyStudyGoalHours: number;
  }) =>
    withStorageMode(
      () =>
        authFetch<{ user: DbUser }>('/api/users/profile', {
          method: 'PATCH',
          body: JSON.stringify(payload),
        }),
      () => guestStore.updateProfile(payload)
    ),

  upsertEnrollment: (payload: { subjectId: number; examDate: string; targetGrade?: string }) =>
    withStorageMode(
      () =>
        authFetch<{ enrollment: unknown }>('/api/users/enrollments', {
          method: 'POST',
          body: JSON.stringify(payload),
        }),
      () => guestStore.upsertEnrollment(payload)
    ),

  deleteEnrollment: (subjectId: number) =>
    withStorageMode(
      () => authFetch<{ ok: boolean }>(`/api/users/enrollments/${subjectId}`, { method: 'DELETE' }),
      () => guestStore.deleteEnrollment(subjectId)
    ),

  // Documents & RAG
  listDocuments: () =>
    withStorageMode(
      () => authFetch<{ documents: DocumentItem[] }>('/api/documents'),
      () => guestStore.listDocuments()
    ),

  uploadDocument: (formData: FormData) =>
    withStorageMode(
      () =>
        authFetch<{ document: DocumentItem; chunkCount: number }>('/api/documents/upload', {
          method: 'POST',
          body: formData,
        }),
      () => guestStore.uploadDocument(formData)
    ),

  searchDocument: (documentId: number, query: string) =>
    withStorageMode(
      () =>
        authFetch<{ matches: Array<{ chunkId: number; pageNumber: number; content: string }> }>(
          `/api/documents/${documentId}/search?q=${encodeURIComponent(query)}`
        ),
      () => guestStore.searchDocument(documentId, query)
    ),

  deleteDocument: (documentId: number) =>
    withStorageMode(
      () => authFetch<{ ok: boolean }>(`/api/documents/${documentId}`, { method: 'DELETE' }),
      () => guestStore.deleteDocument(documentId)
    ),

  listConversations: () =>
    withStorageMode(
      () => authFetch<{ conversations: ConversationItem[] }>('/api/ai/chat/conversations'),
      () => guestStore.listConversations()
    ),

  sendRagChat: (payload: {
    conversationId?: number | null;
    documentId?: number | null;
    subjectId?: number | null;
    question: string;
  }) =>
    withStorageMode(
      () =>
        authFetch<{
          conversationId: number;
          message: ConversationItem['messages'][number];
          followUpQuestions: string[];
        }>('/api/ai/chat', {
          method: 'POST',
          body: JSON.stringify(payload),
        }),
      () => guestStore.sendRagChat(payload)
    ),

  deleteConversation: (conversationId: number) =>
    withStorageMode(
      () => authFetch<{ ok: boolean }>(`/api/ai/chat/${conversationId}`, { method: 'DELETE' }),
      () => guestStore.deleteConversation(conversationId)
    ),

  // PDF Intelligence Summaries
  listSummaries: () =>
    withStorageMode(
      () => authFetch<{ summaries: SummaryIntelligenceItem[] }>('/api/ai/summarize'),
      () => guestStore.listSummaries()
    ),

  generateSummary: (documentId: number) =>
    withStorageMode(
      () =>
        authFetch<{ summary: SummaryIntelligenceItem }>(`/api/ai/summarize/${documentId}`, {
          method: 'POST',
        }),
      () => guestStore.generateSummary(documentId)
    ),

  // Quizzes
  listQuizzes: () =>
    withStorageMode(
      () => authFetch<{ quizzes: QuizItem[] }>('/api/ai/quiz'),
      () => guestStore.listQuizzes()
    ),

  generateQuiz: (payload: {
    subjectId?: number | null;
    subjectName: string;
    topic: string;
    difficulty: 'easy' | 'medium' | 'hard';
    questionCount: number;
    timeLimitMinutes: number;
  }) =>
    withStorageMode(
      () =>
        authFetch<{ quiz: QuizItem }>('/api/ai/quiz/generate', {
          method: 'POST',
          body: JSON.stringify(payload),
        }),
      () => guestStore.generateQuiz(payload)
    ),

  submitQuiz: (
    attemptId: number,
    payload: {
      answers: Array<{ questionId: number; selectedIndex: number }>;
      timeTakenSeconds: number;
    }
  ) =>
    withStorageMode(
      () =>
        authFetch<{ attempt: QuizAttemptItem; responses: QuizResponseItem[] }>(
          `/api/ai/quiz/${attemptId}/submit`,
          {
            method: 'POST',
            body: JSON.stringify(payload),
          }
        ),
      () => guestStore.submitQuiz(attemptId, payload)
    ),

  deleteQuiz: (quizId: number) =>
    withStorageMode(
      () => authFetch<{ ok: boolean }>(`/api/ai/quiz/${quizId}`, { method: 'DELETE' }),
      () => guestStore.deleteQuiz(quizId)
    ),

  // Study Plans
  listStudyPlans: () =>
    withStorageMode(
      () => authFetch<{ studyPlans: StudyPlanItem[] }>('/api/study-plans'),
      () => guestStore.listStudyPlans()
    ),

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
    withStorageMode(
      () =>
        authFetch<{ studyPlan: StudyPlanItem }>('/api/study-plans/generate', {
          method: 'POST',
          body: JSON.stringify(payload),
        }),
      () => guestStore.generateStudyPlan(payload)
    ),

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
    withStorageMode(
      () =>
        authFetch<{ session: StudySessionItem }>(`/api/study-plans/sessions/${sessionId}`, {
          method: 'PATCH',
          body: JSON.stringify(payload),
        }),
      () => guestStore.updateStudySession(sessionId, payload)
    ),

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
    withStorageMode(
      () =>
        authFetch<{ session: StudySessionItem }>(`/api/study-plans/${planId}/sessions`, {
          method: 'POST',
          body: JSON.stringify(payload),
        }),
      () => guestStore.addStudySession(planId, payload)
    ),

  deleteStudyPlan: (planId: number) =>
    withStorageMode(
      () => authFetch<{ ok: boolean }>(`/api/study-plans/${planId}`, { method: 'DELETE' }),
      () => guestStore.deleteStudyPlan(planId)
    ),

  // Tasks & Assignments
  listTasks: () =>
    withStorageMode(
      () => authFetch<{ tasks: TaskItem[] }>('/api/tasks'),
      () => guestStore.listTasks()
    ),

  createTask: (payload: {
    title: string;
    subjectId?: number | null;
    subjectName: string;
    description?: string;
    dueDate: string;
    priority: 'low' | 'medium' | 'high';
  }) =>
    withStorageMode(
      () =>
        authFetch<{ task: TaskItem }>('/api/tasks', {
          method: 'POST',
          body: JSON.stringify(payload),
        }),
      () => guestStore.createTask(payload)
    ),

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
    withStorageMode(
      () =>
        authFetch<{ task: TaskItem }>(`/api/tasks/${taskId}`, {
          method: 'PATCH',
          body: JSON.stringify(payload),
        }),
      () => guestStore.updateTask(taskId, payload)
    ),

  deleteTask: (taskId: number) =>
    withStorageMode(
      () => authFetch<{ ok: boolean }>(`/api/tasks/${taskId}`, { method: 'DELETE' }),
      () => guestStore.deleteTask(taskId)
    ),

  listAssignments: () =>
    withStorageMode(
      () => authFetch<{ assignments: AssignmentItem[] }>('/api/assignments'),
      () => guestStore.listAssignments()
    ),

  // Analytics & Adaptive Engine
  getAdaptiveAnalysis: () =>
    withStorageMode(
      () => authFetch<AdaptiveAnalysisResult>('/api/analytics/adaptive'),
      () => guestStore.getAdaptiveAnalysis()
    ),

  getAnalyticsOverview: () =>
    withStorageMode(
      () => authFetch<AnalyticsOverview>('/api/analytics/overview'),
      () => guestStore.getAnalyticsOverview()
    ),

  logStudyHours: (payload: { subjectName: string; hours: number; notes?: string }) =>
    withStorageMode(
      () =>
        authFetch<{ log: unknown }>('/api/analytics/log-study', {
          method: 'POST',
          body: JSON.stringify(payload),
        }),
      () => guestStore.logStudyHours(payload)
    ),

  // Notifications & Automation
  listNotifications: () =>
    withStorageMode(
      () => authFetch<{ notifications: NotificationItem[] }>('/api/notifications'),
      () => guestStore.listNotifications()
    ),

  markNotificationRead: (id: number) =>
    withStorageMode(
      () =>
        authFetch<{ notification: NotificationItem }>(`/api/notifications/${id}/read`, {
          method: 'PATCH',
        }),
      () => guestStore.markNotificationRead(id)
    ),

  markAllNotificationsRead: () =>
    withStorageMode(
      () => authFetch<{ ok: boolean }>('/api/notifications/mark-all-read', { method: 'POST' }),
      () => guestStore.markAllNotificationsRead()
    ),

  runAutomation: () =>
    withStorageMode(
      () => authFetch<{ createdCount: number }>('/api/notifications/run-automation', { method: 'POST' }),
      () => guestStore.runAutomation()
    ),

  // Faculty Panel (Requires server PostgreSQL & faculty role)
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

  // Admin Panel (Requires server PostgreSQL & admin role)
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
    withStorageMode(
      () => authFetch<AutomationDashboardData>('/api/automation/dashboard'),
      () => guestStore.getAutomationDashboard()
    ),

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
    withStorageMode(
      () =>
        authFetch<{ rule: AutomationRuleItem }>('/api/automation/rules', {
          method: 'POST',
          body: JSON.stringify(payload),
        }),
      () => guestStore.createAutomationRule(payload)
    ),

  updateAutomationRule: (
    ruleId: number,
    payload: Partial<{
      name: string;
      description: string;
      enabled: boolean;
      conditionValue: string;
    }>
  ) =>
    withStorageMode(
      () =>
        authFetch<{ rule: AutomationRuleItem }>(`/api/automation/rules/${ruleId}`, {
          method: 'PATCH',
          body: JSON.stringify(payload),
        }),
      () => guestStore.updateAutomationRule(ruleId, payload)
    ),

  deleteAutomationRule: (ruleId: number) =>
    withStorageMode(
      () => authFetch<{ ok: boolean }>(`/api/automation/rules/${ruleId}`, { method: 'DELETE' }),
      () => guestStore.deleteAutomationRule(ruleId)
    ),

  executeAutomationRule: (ruleId: number) =>
    withStorageMode(
      () =>
        authFetch<{
          result: { executed: number; completed: number; failed: number; skipped: number };
        }>(`/api/automation/rules/${ruleId}/execute`, { method: 'POST' }),
      () => guestStore.executeAutomationRule(ruleId)
    ),

  runAutomationCycle: () =>
    withStorageMode(
      () =>
        authFetch<{ executed: number; completed: number; failed: number; skipped: number }>(
          '/api/automation/run-cycle',
          { method: 'POST' }
        ),
      () => guestStore.runAutomationCycle()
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
    withStorageMode(
      () =>
        authFetch<{ preferences: AutomationPreferencesItem }>('/api/automation/preferences', {
          method: 'PATCH',
          body: JSON.stringify(payload),
        }),
      () => guestStore.updateAutomationPreferences(payload)
    ),

  generateWeeklyReport: () =>
    withStorageMode(
      () =>
        authFetch<{ report: WeeklyReportItem }>('/api/automation/reports/generate', {
          method: 'POST',
        }),
      () => guestStore.generateWeeklyReport()
    ),

  recalculateStudySchedule: () =>
    withStorageMode(
      () =>
        authFetch<{ studyPlanId: number; sessionCount: number; title: string }>(
          '/api/automation/schedules/recalculate',
          { method: 'POST' }
        ),
      () => guestStore.recalculateStudySchedule()
    ),

  generateWeakTopicQuiz: () =>
    withStorageMode(
      () =>
        authFetch<{ quizId: number; subjectName: string; topic: string; questionCount: number }>(
          '/api/automation/quizzes/generate-weak',
          { method: 'POST' }
        ),
      () => guestStore.generateWeakTopicQuiz()
    ),

  updateRevisionStatus: (
    id: number,
    status: 'pending' | 'in_progress' | 'completed'
  ) =>
    withStorageMode(
      () =>
        authFetch<{ revision: RevisionQueueItem }>(`/api/automation/revisions/${id}`, {
          method: 'PATCH',
          body: JSON.stringify({ status }),
        }),
      () => guestStore.updateRevisionStatus(id, status)
    ),

  getAdminAutomationRuns: () =>
    authFetch<{ runs: AdminAutomationRunItem[] }>('/api/automation/admin/runs'),

  // Module 1: AI Coding Assistant
  getCodingOverview: () =>
    withStorageMode(
      () =>
        authFetch<{ sessions: CodingSessionItem[]; questions: CodingQuestionItem[] }>(
          '/api/coding/overview'
        ),
      () => guestStore.getCodingOverview()
    ),

  analyzeCode: (payload: {
    language: CodingLanguage;
    mode: CodingMode;
    title?: string;
    codeSnippet?: string;
    prompt?: string;
  }) =>
    withStorageMode(
      () =>
        authFetch<{ session: CodingSessionItem }>('/api/coding/analyze', {
          method: 'POST',
          body: JSON.stringify(payload),
        }),
      () => guestStore.analyzeCode(payload)
    ),

  generateCodingPractice: (payload: {
    language: CodingLanguage;
    topic: string;
    difficulty: 'easy' | 'medium' | 'hard';
  }) =>
    withStorageMode(
      () =>
        authFetch<{ question: CodingQuestionItem }>('/api/coding/practice/generate', {
          method: 'POST',
          body: JSON.stringify(payload),
        }),
      () => guestStore.generateCodingPractice(payload)
    ),

  toggleCodingPracticeComplete: (id: number) =>
    withStorageMode(
      () =>
        authFetch<{ question: CodingQuestionItem }>(`/api/coding/practice/${id}/complete`, {
          method: 'PATCH',
        }),
      () => guestStore.toggleCodingPracticeComplete(id)
    ),

  deleteCodingSession: (id: number) =>
    withStorageMode(
      () => authFetch<{ ok: boolean }>(`/api/coding/sessions/${id}`, { method: 'DELETE' }),
      () => guestStore.deleteCodingSession(id)
    ),

  deleteCodingPractice: (id: number) =>
    withStorageMode(
      () => authFetch<{ ok: boolean }>(`/api/coding/practice/${id}`, { method: 'DELETE' }),
      () => guestStore.deleteCodingPractice(id)
    ),

  // Module 4: AI Voice Assistant
  getVoiceLogs: () =>
    withStorageMode(
      () => authFetch<{ logs: VoiceLogItem[] }>('/api/voice/logs'),
      () => guestStore.getVoiceLogs()
    ),

  askVoiceAssistant: (payload: {
    transcript: string;
    inputMode: 'voice' | 'text';
    ttsUsed: boolean;
    subjectName?: string;
  }) =>
    withStorageMode(
      () =>
        authFetch<{ log: VoiceLogItem }>('/api/voice/ask', {
          method: 'POST',
          body: JSON.stringify(payload),
        }),
      () => guestStore.askVoiceAssistant(payload)
    ),

  // Module 2: AI Career & Resume Assistant
  getCareerOverview: () =>
    withStorageMode(
      () =>
        authFetch<{ profile: CareerProfileItem; resumes: ResumeAnalysisItem[] }>('/api/career/overview'),
      () => guestStore.getCareerOverview()
    ),

  uploadResume: (formData: FormData) =>
    withStorageMode(
      () =>
        authFetch<{ resume: ResumeAnalysisItem }>('/api/career/resume/upload', {
          method: 'POST',
          body: formData,
        }),
      () => guestStore.uploadResume(formData)
    ),

  generateCareerRoadmap: (payload: {
    targetRole: string;
    careerInterests: string[];
    currentSkills: string[];
  }) =>
    withStorageMode(
      () =>
        authFetch<{ profile: CareerProfileItem }>('/api/career/roadmap', {
          method: 'POST',
          body: JSON.stringify(payload),
        }),
      () => guestStore.generateCareerRoadmap(payload)
    ),

  // Module 3: Smart Attendance Management
  getAttendanceOverview: () =>
    withStorageMode(
      () =>
        authFetch<{
          subjects: AttendanceSubjectItem[];
          records: AttendanceRecordItem[];
          overallPercentage: number;
          shortageCount: number;
          attendanceThreshold: number;
        }>('/api/attendance/overview'),
      () => guestStore.getAttendanceOverview()
    ),

  createAttendanceSubject: (payload: {
    code: string;
    name: string;
    subjectId?: number | null;
    targetPercentage: number;
  }) =>
    withStorageMode(
      () =>
        authFetch<{ subject: AttendanceSubjectItem }>('/api/attendance/subjects', {
          method: 'POST',
          body: JSON.stringify(payload),
        }),
      () => guestStore.createAttendanceSubject(payload)
    ),

  createAttendanceRecord: (payload: {
    attendanceSubjectId: number;
    sessionDate: string;
    status: 'present' | 'absent';
    sourceType?: 'manual' | 'verified';
    notes?: string;
  }) =>
    withStorageMode(
      () =>
        authFetch<{ record: AttendanceRecordItem; stats: unknown }>('/api/attendance/records', {
          method: 'POST',
          body: JSON.stringify(payload),
        }),
      () => guestStore.createAttendanceRecord(payload)
    ),

  updateAttendanceRecord: (
    id: number,
    payload: Partial<{
      status: 'present' | 'absent';
      sessionDate: string;
      sourceType: 'manual' | 'verified';
      notes: string;
    }>
  ) =>
    withStorageMode(
      () =>
        authFetch<{ record: AttendanceRecordItem }>(`/api/attendance/records/${id}`, {
          method: 'PATCH',
          body: JSON.stringify(payload),
        }),
      () => guestStore.updateAttendanceRecord(id, payload)
    ),

  deleteAttendanceSubject: (id: number) =>
    withStorageMode(
      () => authFetch<{ ok: boolean }>(`/api/attendance/subjects/${id}`, { method: 'DELETE' }),
      () => guestStore.deleteAttendanceSubject(id)
    ),

  deleteAttendanceRecord: (id: number) =>
    withStorageMode(
      () => authFetch<{ ok: boolean }>(`/api/attendance/records/${id}`, { method: 'DELETE' }),
      () => guestStore.deleteAttendanceRecord(id)
    ),

  // Module 5: Gamification & Student Engagement
  getGamificationOverview: () =>
    withStorageMode(
      () => authFetch<GamificationOverview>('/api/gamification/overview'),
      () => guestStore.getGamificationOverview()
    ),

  updateWeeklyGoal: (weeklyGoalPoints: number) =>
    withStorageMode(
      () =>
        authFetch<{ streak: GamificationOverview['streak'] }>('/api/gamification/weekly-goal', {
          method: 'PATCH',
          body: JSON.stringify({ weeklyGoalPoints }),
        }),
      () => guestStore.updateWeeklyGoal(weeklyGoalPoints)
    ),

  // Module 6: AI Exam Preparation Mode
  getExamPrepOverview: () =>
    withStorageMode(
      () =>
        authFetch<{
          syllabi: ExamSyllabusItem[];
          mockTests: MockTestItem[];
          attempts: MockTestAttemptItem[];
        }>('/api/exam-prep/overview'),
      () => guestStore.getExamPrepOverview()
    ),

  createExamSyllabus: (payload: {
    subjectId?: number | null;
    subjectName: string;
    examDate?: string;
    targetScore: number;
    topicsRaw: string;
  }) =>
    withStorageMode(
      () =>
        authFetch<{ syllabus: ExamSyllabusItem }>('/api/exam-prep/syllabi', {
          method: 'POST',
          body: JSON.stringify(payload),
        }),
      () => guestStore.createExamSyllabus(payload)
    ),

  updateExamTopic: (
    id: number,
    payload: Partial<{
      completed: boolean;
      isImportant: boolean;
      weightage: 'low' | 'medium' | 'high';
    }>
  ) =>
    withStorageMode(
      () =>
        authFetch<{ topic: ExamTopicItem; syllabus: ExamSyllabusItem }>(
          `/api/exam-prep/topics/${id}`,
          {
            method: 'PATCH',
            body: JSON.stringify(payload),
          }
        ),
      () => guestStore.updateExamTopic(id, payload)
    ),

  generateExamAiPlan: (syllabusId: number) =>
    withStorageMode(
      () =>
        authFetch<{ syllabus: ExamSyllabusItem }>(`/api/exam-prep/syllabi/${syllabusId}/ai-plan`, {
          method: 'POST',
        }),
      () => guestStore.generateExamAiPlan(syllabusId)
    ),

  generateMockTest: (payload: {
    syllabusId: number;
    questionCount: number;
    durationMinutes: number;
  }) =>
    withStorageMode(
      () =>
        authFetch<{ mockTest: MockTestItem }>('/api/exam-prep/mock-tests/generate', {
          method: 'POST',
          body: JSON.stringify(payload),
        }),
      () => guestStore.generateMockTest(payload)
    ),

  submitMockTest: (
    mockTestId: number,
    payload: {
      answers: Array<{ questionIndex: number; selectedIndex: number }>;
      timeTakenSeconds: number;
    }
  ) =>
    withStorageMode(
      () =>
        authFetch<{ attempt: MockTestAttemptItem }>(
          `/api/exam-prep/mock-tests/${mockTestId}/submit`,
          {
            method: 'POST',
            body: JSON.stringify(payload),
          }
        ),
      () => guestStore.submitMockTest(mockTestId, payload)
    ),

  deleteExamSyllabus: (id: number) =>
    withStorageMode(
      () => authFetch<{ ok: boolean }>(`/api/exam-prep/syllabi/${id}`, { method: 'DELETE' }),
      () => guestStore.deleteExamSyllabus(id)
    ),
};
