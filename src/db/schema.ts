import { relations } from 'drizzle-orm';
import {
  boolean,
  index,
  integer,
  jsonb,
  pgTable,
  real,
  serial,
  text,
  timestamp,
  uniqueIndex,
} from 'drizzle-orm/pg-core';

// 1. roles
export const roles = pgTable('roles', {
  id: serial('id').primaryKey(),
  name: text('name').notNull().unique(), // 'student' | 'faculty' | 'admin'
  description: text('description').notNull().default(''),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

// 2. users
export const users = pgTable(
  'users',
  {
    id: serial('id').primaryKey(),
    uid: text('uid').notNull().unique(), // Firebase Auth UID
    email: text('email').notNull(),
    displayName: text('display_name').notNull(),
    roleId: integer('role_id').references(() => roles.id),
    roleName: text('role_name').notNull().default('student'), // 'student' | 'faculty' | 'admin'
    branch: text('branch').notNull().default('B.Tech CSE (Data Science)'),
    semester: text('semester').notNull().default('Semester 6'),
    college: text('college').notNull().default('Institute of Engineering & Technology'),
    dailyStudyGoalHours: real('daily_study_goal_hours').notNull().default(4),
    isActive: boolean('is_active').notNull().default(true),
    seededDemo: boolean('seeded_demo').notNull().default(false),
    createdAt: timestamp('created_at').defaultNow().notNull(),
    updatedAt: timestamp('updated_at').defaultNow().notNull(),
  },
  (table) => [index('users_role_idx').on(table.roleName)]
);

// 3. subjects
export const subjects = pgTable('subjects', {
  id: serial('id').primaryKey(),
  code: text('code').notNull().unique(),
  name: text('name').notNull(),
  semester: text('semester').notNull().default('Semester 6'),
  credits: integer('credits').notNull().default(4),
  difficulty: text('difficulty').notNull().default('medium'), // 'easy' | 'medium' | 'hard'
  facultyUserId: integer('faculty_user_id').references(() => users.id, { onDelete: 'set null' }),
  description: text('description').notNull().default(''),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

// 4. student_subjects
export const studentSubjects = pgTable(
  'student_subjects',
  {
    id: serial('id').primaryKey(),
    userId: integer('user_id')
      .references(() => users.id, { onDelete: 'cascade' })
      .notNull(),
    subjectId: integer('subject_id')
      .references(() => subjects.id, { onDelete: 'cascade' })
      .notNull(),
    examDate: text('exam_date').notNull().default(''), // YYYY-MM-DD
    targetGrade: text('target_grade').notNull().default('A'),
    createdAt: timestamp('created_at').defaultNow().notNull(),
  },
  (table) => [uniqueIndex('student_subject_unique_idx').on(table.userId, table.subjectId)]
);

// 5. documents
export const documents = pgTable(
  'documents',
  {
    id: serial('id').primaryKey(),
    userId: integer('user_id')
      .references(() => users.id, { onDelete: 'cascade' })
      .notNull(),
    subjectId: integer('subject_id').references(() => subjects.id, { onDelete: 'set null' }),
    title: text('title').notNull(),
    fileName: text('file_name').notNull(),
    fileSizeBytes: integer('file_size_bytes').notNull().default(0),
    pageCount: integer('page_count').notNull().default(1),
    scope: text('scope').notNull().default('private'), // 'private' | 'course_resource'
    rawText: text('raw_text').notNull().default(''),
    createdAt: timestamp('created_at').defaultNow().notNull(),
  },
  (table) => [index('documents_user_idx').on(table.userId)]
);

// 6. document_chunks (stores text chunks + Gemini embeddings for RAG retrieval)
export const documentChunks = pgTable(
  'document_chunks',
  {
    id: serial('id').primaryKey(),
    documentId: integer('document_id')
      .references(() => documents.id, { onDelete: 'cascade' })
      .notNull(),
    userId: integer('user_id')
      .references(() => users.id, { onDelete: 'cascade' })
      .notNull(),
    chunkIndex: integer('chunk_index').notNull(),
    pageNumber: integer('page_number').notNull().default(1),
    content: text('content').notNull(),
    embeddingJson: jsonb('embedding_json').$type<number[]>().notNull(),
    createdAt: timestamp('created_at').defaultNow().notNull(),
  },
  (table) => [
    index('chunks_doc_idx').on(table.documentId),
    index('chunks_user_idx').on(table.userId),
  ]
);

// 7. conversations
export const conversations = pgTable(
  'conversations',
  {
    id: serial('id').primaryKey(),
    userId: integer('user_id')
      .references(() => users.id, { onDelete: 'cascade' })
      .notNull(),
    subjectId: integer('subject_id').references(() => subjects.id, { onDelete: 'set null' }),
    title: text('title').notNull(),
    mode: text('mode').notNull().default('rag'), // 'rag' | 'tutor'
    createdAt: timestamp('created_at').defaultNow().notNull(),
    updatedAt: timestamp('updated_at').defaultNow().notNull(),
  },
  (table) => [index('conversations_user_idx').on(table.userId)]
);

// 8. chat_messages
export const chatMessages = pgTable(
  'chat_messages',
  {
    id: serial('id').primaryKey(),
    conversationId: integer('conversation_id')
      .references(() => conversations.id, { onDelete: 'cascade' })
      .notNull(),
    role: text('role').notNull(), // 'user' | 'assistant'
    content: text('content').notNull(),
    citationsJson: jsonb('citations_json')
      .$type<Array<{ documentId: number; documentTitle: string; pageNumber: number; similarity: number; snippet: string }>>()
      .notNull()
      .default([]),
    sufficientContext: boolean('sufficient_context').notNull().default(true),
    createdAt: timestamp('created_at').defaultNow().notNull(),
  },
  (table) => [index('chat_messages_conv_idx').on(table.conversationId)]
);

// 9. summaries
export const summaries = pgTable(
  'summaries',
  {
    id: serial('id').primaryKey(),
    documentId: integer('document_id')
      .references(() => documents.id, { onDelete: 'cascade' })
      .notNull(),
    userId: integer('user_id')
      .references(() => users.id, { onDelete: 'cascade' })
      .notNull(),
    chapterSummariesJson: jsonb('chapter_summaries_json')
      .$type<Array<{ chapter: string; summary: string }>>()
      .notNull()
      .default([]),
    importantTopicsJson: jsonb('important_topics_json').$type<string[]>().notNull().default([]),
    keyDefinitionsJson: jsonb('key_definitions_json')
      .$type<Array<{ term: string; definition: string }>>()
      .notNull()
      .default([]),
    revisionNotes: text('revision_notes').notNull().default(''),
    qaSetJson: jsonb('qa_set_json')
      .$type<Array<{ question: string; answer: string }>>()
      .notNull()
      .default([]),
    importantConceptsJson: jsonb('important_concepts_json').$type<string[]>().notNull().default([]),
    createdAt: timestamp('created_at').defaultNow().notNull(),
  },
  (table) => [index('summaries_user_idx').on(table.userId)]
);

// 10. quizzes
export const quizzes = pgTable(
  'quizzes',
  {
    id: serial('id').primaryKey(),
    userId: integer('user_id')
      .references(() => users.id, { onDelete: 'cascade' })
      .notNull(),
    subjectId: integer('subject_id').references(() => subjects.id, { onDelete: 'set null' }),
    subjectName: text('subject_name').notNull(),
    topic: text('topic').notNull(),
    difficulty: text('difficulty').notNull().default('medium'),
    totalQuestions: integer('total_questions').notNull().default(5),
    timeLimitMinutes: integer('time_limit_minutes').notNull().default(10),
    createdAt: timestamp('created_at').defaultNow().notNull(),
  },
  (table) => [index('quizzes_user_idx').on(table.userId)]
);

// 11. quiz_questions
export const quizQuestions = pgTable(
  'quiz_questions',
  {
    id: serial('id').primaryKey(),
    quizId: integer('quiz_id')
      .references(() => quizzes.id, { onDelete: 'cascade' })
      .notNull(),
    questionIndex: integer('question_index').notNull(),
    questionText: text('question_text').notNull(),
    optionsJson: jsonb('options_json').$type<string[]>().notNull(),
    correctIndex: integer('correct_index').notNull(),
    explanation: text('explanation').notNull(),
  },
  (table) => [index('quiz_questions_quiz_idx').on(table.quizId)]
);

// 12. quiz_attempts
export const quizAttempts = pgTable(
  'quiz_attempts',
  {
    id: serial('id').primaryKey(),
    quizId: integer('quiz_id')
      .references(() => quizzes.id, { onDelete: 'cascade' })
      .notNull(),
    userId: integer('user_id')
      .references(() => users.id, { onDelete: 'cascade' })
      .notNull(),
    score: integer('score').notNull().default(0),
    totalQuestions: integer('total_questions').notNull().default(5),
    percentage: real('percentage').notNull().default(0),
    timeTakenSeconds: integer('time_taken_seconds').notNull().default(0),
    status: text('status').notNull().default('in_progress'), // 'in_progress' | 'completed'
    startedAt: timestamp('started_at').defaultNow().notNull(),
    completedAt: timestamp('completed_at'),
  },
  (table) => [index('quiz_attempts_user_idx').on(table.userId)]
);

// 13. quiz_responses
export const quizResponses = pgTable(
  'quiz_responses',
  {
    id: serial('id').primaryKey(),
    attemptId: integer('attempt_id')
      .references(() => quizAttempts.id, { onDelete: 'cascade' })
      .notNull(),
    questionId: integer('question_id')
      .references(() => quizQuestions.id, { onDelete: 'cascade' })
      .notNull(),
    selectedIndex: integer('selected_index').notNull(),
    isCorrect: boolean('is_correct').notNull(),
  },
  (table) => [index('quiz_responses_attempt_idx').on(table.attemptId)]
);

// 14. study_plans
export const studyPlans = pgTable(
  'study_plans',
  {
    id: serial('id').primaryKey(),
    userId: integer('user_id')
      .references(() => users.id, { onDelete: 'cascade' })
      .notNull(),
    title: text('title').notNull(),
    dailyHours: real('daily_hours').notNull().default(4),
    daysCount: integer('days_count').notNull().default(7),
    focusNotes: text('focus_notes').notNull().default(''),
    createdAt: timestamp('created_at').defaultNow().notNull(),
    updatedAt: timestamp('updated_at').defaultNow().notNull(),
  },
  (table) => [index('study_plans_user_idx').on(table.userId)]
);

// 15. study_sessions
export const studySessions = pgTable(
  'study_sessions',
  {
    id: serial('id').primaryKey(),
    studyPlanId: integer('study_plan_id')
      .references(() => studyPlans.id, { onDelete: 'cascade' })
      .notNull(),
    subjectId: integer('subject_id').references(() => subjects.id, { onDelete: 'set null' }),
    subjectName: text('subject_name').notNull(),
    dayLabel: text('day_label').notNull(),
    sessionDate: text('session_date').notNull(), // YYYY-MM-DD
    topic: text('topic').notNull(),
    durationHours: real('duration_hours').notNull().default(1.5),
    actualHours: real('actual_hours').notNull().default(0),
    sessionType: text('session_type').notNull().default('Concept Review'),
    breakSuggestion: text('break_suggestion').notNull().default('10-min break after 50 mins'),
    priorityRank: integer('priority_rank').notNull().default(1),
    completed: boolean('completed').notNull().default(false),
    notes: text('notes').notNull().default(''),
    createdAt: timestamp('created_at').defaultNow().notNull(),
  },
  (table) => [index('study_sessions_plan_idx').on(table.studyPlanId)]
);

// 16. assignments (created by faculty for subjects)
export const assignments = pgTable(
  'assignments',
  {
    id: serial('id').primaryKey(),
    subjectId: integer('subject_id')
      .references(() => subjects.id, { onDelete: 'cascade' })
      .notNull(),
    createdByUserId: integer('created_by_user_id')
      .references(() => users.id, { onDelete: 'cascade' })
      .notNull(),
    title: text('title').notNull(),
    description: text('description').notNull().default(''),
    dueDate: text('due_date').notNull(), // YYYY-MM-DD
    maxMarks: integer('max_marks').notNull().default(20),
    createdAt: timestamp('created_at').defaultNow().notNull(),
  },
  (table) => [index('assignments_subject_idx').on(table.subjectId)]
);

// 17. tasks (student personal tasks & assignment tracking)
export const tasks = pgTable(
  'tasks',
  {
    id: serial('id').primaryKey(),
    userId: integer('user_id')
      .references(() => users.id, { onDelete: 'cascade' })
      .notNull(),
    subjectId: integer('subject_id').references(() => subjects.id, { onDelete: 'set null' }),
    assignmentId: integer('assignment_id').references(() => assignments.id, { onDelete: 'set null' }),
    subjectName: text('subject_name').notNull().default('General'),
    title: text('title').notNull(),
    description: text('description').notNull().default(''),
    dueDate: text('due_date').notNull(), // YYYY-MM-DD
    priority: text('priority').notNull().default('medium'), // 'low' | 'medium' | 'high'
    status: text('status').notNull().default('pending'), // 'pending' | 'completed'
    createdAt: timestamp('created_at').defaultNow().notNull(),
    updatedAt: timestamp('updated_at').defaultNow().notNull(),
  },
  (table) => [index('tasks_user_idx').on(table.userId)]
);

// 18. notifications
export const notifications = pgTable(
  'notifications',
  {
    id: serial('id').primaryKey(),
    userId: integer('user_id')
      .references(() => users.id, { onDelete: 'cascade' })
      .notNull(),
    category: text('category').notNull().default('reminder'), // 'deadline' | 'study_plan' | 'weekly_summary' | 'revision' | 'system'
    title: text('title').notNull(),
    message: text('message').notNull(),
    isRead: boolean('is_read').notNull().default(false),
    createdAt: timestamp('created_at').defaultNow().notNull(),
  },
  (table) => [index('notifications_user_idx').on(table.userId)]
);

// 19. announcements
export const announcements = pgTable(
  'announcements',
  {
    id: serial('id').primaryKey(),
    subjectId: integer('subject_id').references(() => subjects.id, { onDelete: 'set null' }),
    authorUserId: integer('author_user_id')
      .references(() => users.id, { onDelete: 'cascade' })
      .notNull(),
    title: text('title').notNull(),
    body: text('body').notNull(),
    audience: text('audience').notNull().default('all'), // 'all' | 'students' | 'faculty'
    createdAt: timestamp('created_at').defaultNow().notNull(),
  },
  (table) => [index('announcements_created_idx').on(table.createdAt)]
);

// 20. activity_logs
export const activityLogs = pgTable(
  'activity_logs',
  {
    id: serial('id').primaryKey(),
    userId: integer('user_id')
      .references(() => users.id, { onDelete: 'cascade' })
      .notNull(),
    actionType: text('action_type').notNull(), // 'study_session' | 'quiz_completed' | 'pdf_uploaded' | 'rag_query' | 'task_completed' | 'role_updated'
    entityType: text('entity_type').notNull(),
    entityId: integer('entity_id'),
    summary: text('summary').notNull(),
    hoursLogged: real('hours_logged').notNull().default(0),
    createdAt: timestamp('created_at').defaultNow().notNull(),
  },
  (table) => [index('activity_logs_user_idx').on(table.userId)]
);

// 21. automation_preferences
export const automationPreferences = pgTable('automation_preferences', {
  id: serial('id').primaryKey(),
  userId: integer('user_id')
    .references(() => users.id, { onDelete: 'cascade' })
    .notNull()
    .unique(),
  autoScheduleEnabled: boolean('auto_schedule_enabled').notNull().default(true),
  deadlineReminderDaysJson: jsonb('deadline_reminder_days_json')
    .$type<number[]>()
    .notNull()
    .default([3, 1]),
  customReminderDays: integer('custom_reminder_days').notNull().default(5),
  autoQuizEnabled: boolean('auto_quiz_enabled').notNull().default(true),
  quizFrequencyDays: integer('quiz_frequency_days').notNull().default(3),
  weakTopicThreshold: integer('weak_topic_threshold').notNull().default(60),
  weeklyReportEnabled: boolean('weekly_report_enabled').notNull().default(true),
  autoPdfIntelligence: boolean('auto_pdf_intelligence').notNull().default(true),
  attendanceThreshold: integer('attendance_threshold').notNull().default(75),
  learningTwinThreshold: integer('learning_twin_threshold').notNull().default(60),
  revisionIntervalsJson: jsonb('revision_intervals_json')
    .$type<number[]>()
    .notNull()
    .default([1, 3, 7, 14]),
  updatedAt: timestamp('updated_at').defaultNow().notNull(),
});

// 22. automation_rules (Trigger -> Condition -> Action workflows)
export const automationRules = pgTable(
  'automation_rules',
  {
    id: serial('id').primaryKey(),
    userId: integer('user_id')
      .references(() => users.id, { onDelete: 'cascade' })
      .notNull(),
    name: text('name').notNull(),
    description: text('description').notNull().default(''),
    triggerType: text('trigger_type').notNull(), // 'quiz_submitted' | 'deadline_approaching' | 'weekly_schedule' | 'pdf_uploaded' | 'schedule_change' | 'low_score_streak'
    conditionField: text('condition_field').notNull(), // 'score_below' | 'task_incomplete' | 'weekly_data_ready' | 'pdf_processed' | 'exam_changed' | 'always'
    conditionOperator: text('condition_operator').notNull().default('lt'),
    conditionValue: text('condition_value').notNull().default('50'),
    actionType: text('action_type').notNull(), // 'adaptive_revision_and_notify' | 'send_deadline_reminder' | 'generate_weekly_report' | 'summarize_and_index_pdf' | 'recalculate_study_schedule' | 'generate_practice_quiz'
    actionConfigJson: jsonb('action_config_json').$type<Record<string, unknown>>().notNull().default({}),
    enabled: boolean('enabled').notNull().default(true),
    scheduleCron: text('schedule_cron').notNull().default('event'),
    nextRunAt: timestamp('next_run_at'),
    lastRunAt: timestamp('last_run_at'),
    runCount: integer('run_count').notNull().default(0),
    createdAt: timestamp('created_at').defaultNow().notNull(),
    updatedAt: timestamp('updated_at').defaultNow().notNull(),
  },
  (table) => [index('automation_rules_user_idx').on(table.userId)]
);

// 23. automation_runs (execution audit history + idempotency tracking)
export const automationRuns = pgTable(
  'automation_runs',
  {
    id: serial('id').primaryKey(),
    userId: integer('user_id')
      .references(() => users.id, { onDelete: 'cascade' })
      .notNull(),
    ruleId: integer('rule_id').references(() => automationRules.id, { onDelete: 'set null' }),
    ruleName: text('rule_name').notNull().default('System Rule'),
    triggerType: text('trigger_type').notNull(),
    status: text('status').notNull(), // 'completed' | 'failed' | 'skipped_duplicate'
    idempotencyKey: text('idempotency_key').notNull(),
    attemptCount: integer('attempt_count').notNull().default(1),
    inputSummary: text('input_summary').notNull().default(''),
    outputSummary: text('output_summary').notNull().default(''),
    errorMessage: text('error_message').notNull().default(''),
    durationMs: integer('duration_ms').notNull().default(0),
    executedAt: timestamp('executed_at').defaultNow().notNull(),
  },
  (table) => [
    index('automation_runs_user_idx').on(table.userId),
    uniqueIndex('automation_runs_idempotency_idx').on(table.userId, table.idempotencyKey),
  ]
);

// 24. weekly_reports
export const weeklyReports = pgTable(
  'weekly_reports',
  {
    id: serial('id').primaryKey(),
    userId: integer('user_id')
      .references(() => users.id, { onDelete: 'cascade' })
      .notNull(),
    weekStartDate: text('week_start_date').notNull(),
    weekEndDate: text('week_end_date').notNull(),
    avgQuizScore: real('avg_quiz_score').notNull().default(0),
    totalStudyHours: real('total_study_hours').notNull().default(0),
    tasksCompleted: integer('tasks_completed').notNull().default(0),
    tasksPending: integer('tasks_pending').notNull().default(0),
    weakTopicsJson: jsonb('weak_topics_json').$type<string[]>().notNull().default([]),
    aiRecommendations: text('ai_recommendations').notNull().default(''),
    reportSummary: text('report_summary').notNull().default(''),
    createdAt: timestamp('created_at').defaultNow().notNull(),
  },
  (table) => [index('weekly_reports_user_idx').on(table.userId)]
);

// 25. revision_queue
export const revisionQueue = pgTable(
  'revision_queue',
  {
    id: serial('id').primaryKey(),
    userId: integer('user_id')
      .references(() => users.id, { onDelete: 'cascade' })
      .notNull(),
    subjectId: integer('subject_id').references(() => subjects.id, { onDelete: 'set null' }),
    subjectName: text('subject_name').notNull(),
    topic: text('topic').notNull(),
    latestScore: real('latest_score').notNull().default(0),
    failureStreak: integer('failure_streak').notNull().default(1),
    priorityScore: real('priority_score').notNull().default(70),
    status: text('status').notNull().default('pending'), // 'pending' | 'in_progress' | 'completed'
    sourceQuizId: integer('source_quiz_id'),
    createdAt: timestamp('created_at').defaultNow().notNull(),
    updatedAt: timestamp('updated_at').defaultNow().notNull(),
  },
  (table) => [index('revision_queue_user_idx').on(table.userId)]
);

// 26. attendance_subjects
export const attendanceSubjects = pgTable(
  'attendance_subjects',
  {
    id: serial('id').primaryKey(),
    userId: integer('user_id')
      .references(() => users.id, { onDelete: 'cascade' })
      .notNull(),
    subjectId: integer('subject_id').references(() => subjects.id, { onDelete: 'set null' }),
    code: text('code').notNull(),
    name: text('name').notNull(),
    targetPercentage: integer('target_percentage').notNull().default(75),
    sourceType: text('source_type').notNull().default('manual'), // 'manual' | 'verified'
    createdAt: timestamp('created_at').defaultNow().notNull(),
    updatedAt: timestamp('updated_at').defaultNow().notNull(),
  },
  (table) => [index('attendance_subjects_user_idx').on(table.userId)]
);

// 27. attendance_records
export const attendanceRecords = pgTable(
  'attendance_records',
  {
    id: serial('id').primaryKey(),
    userId: integer('user_id')
      .references(() => users.id, { onDelete: 'cascade' })
      .notNull(),
    attendanceSubjectId: integer('attendance_subject_id')
      .references(() => attendanceSubjects.id, { onDelete: 'cascade' })
      .notNull(),
    sessionDate: text('session_date').notNull(), // YYYY-MM-DD
    status: text('status').notNull(), // 'present' | 'absent'
    sourceType: text('source_type').notNull().default('manual'), // 'manual' | 'verified'
    verifiedByUserId: integer('verified_by_user_id').references(() => users.id, {
      onDelete: 'set null',
    }),
    notes: text('notes').notNull().default(''),
    createdAt: timestamp('created_at').defaultNow().notNull(),
    updatedAt: timestamp('updated_at').defaultNow().notNull(),
  },
  (table) => [
    index('attendance_records_user_idx').on(table.userId),
    index('attendance_records_subj_idx').on(table.attendanceSubjectId),
  ]
);

// 28. resumes
export const resumes = pgTable(
  'resumes',
  {
    id: serial('id').primaryKey(),
    userId: integer('user_id')
      .references(() => users.id, { onDelete: 'cascade' })
      .notNull(),
    fileName: text('file_name').notNull(),
    fileSizeBytes: integer('file_size_bytes').notNull().default(0),
    extractedText: text('extracted_text').notNull().default(''),
    parsedProfileJson: jsonb('parsed_profile_json')
      .$type<{
        headline?: string;
        skills: string[];
        education: string[];
        projects: string[];
        experience: string[];
      }>()
      .notNull()
      .default({ skills: [], education: [], projects: [], experience: [] }),
    targetRole: text('target_role').notNull().default('Software Engineer'),
    missingSkillsJson: jsonb('missing_skills_json').$type<string[]>().notNull().default([]),
    recommendationsJson: jsonb('recommendations_json').$type<string[]>().notNull().default([]),
    matchScore: integer('match_score').notNull().default(0),
    createdAt: timestamp('created_at').defaultNow().notNull(),
  },
  (table) => [index('resumes_user_idx').on(table.userId)]
);

// 29. career_profiles
export const careerProfiles = pgTable('career_profiles', {
  id: serial('id').primaryKey(),
  userId: integer('user_id')
    .references(() => users.id, { onDelete: 'cascade' })
    .notNull()
    .unique(),
  targetRole: text('target_role').notNull().default('Full-Stack Software Engineer'),
  careerInterestsJson: jsonb('career_interests_json').$type<string[]>().notNull().default([]),
  currentSkillsJson: jsonb('current_skills_json').$type<string[]>().notNull().default([]),
  missingSkillsJson: jsonb('missing_skills_json').$type<string[]>().notNull().default([]),
  roadmapJson: jsonb('roadmap_json')
    .$type<
      Array<{
        phase: string;
        title: string;
        duration: string;
        tasks: string[];
        resources: string[];
      }>
    >()
    .notNull()
    .default([]),
  interviewPrepJson: jsonb('interview_prep_json')
    .$type<{
      technicalQuestions: Array<{ question: string; topic: string; guidance: string }>;
      hrQuestions: Array<{ question: string; guidance: string }>;
      internshipTips: string[];
    }>()
    .notNull()
    .default({ technicalQuestions: [], hrQuestions: [], internshipTips: [] }),
  updatedAt: timestamp('updated_at').defaultNow().notNull(),
});

// 30. coding_sessions
export const codingSessions = pgTable(
  'coding_sessions',
  {
    id: serial('id').primaryKey(),
    userId: integer('user_id')
      .references(() => users.id, { onDelete: 'cascade' })
      .notNull(),
    language: text('language').notNull().default('python'), // 'c' | 'cpp' | 'python' | 'java' | 'javascript'
    mode: text('mode').notNull().default('explain'), // 'explain' | 'debug' | 'optimize' | 'concept'
    title: text('title').notNull(),
    codeSnippet: text('code_snippet').notNull().default(''),
    prompt: text('prompt').notNull().default(''),
    aiResponseJson: jsonb('ai_response_json')
      .$type<{
        summary: string;
        explanation: string;
        issues: string[];
        optimizedCode: string;
        complexity: string;
        stepByStep: string[];
      }>()
      .notNull()
      .default({
        summary: '',
        explanation: '',
        issues: [],
        optimizedCode: '',
        complexity: '',
        stepByStep: [],
      }),
    createdAt: timestamp('created_at').defaultNow().notNull(),
  },
  (table) => [index('coding_sessions_user_idx').on(table.userId)]
);

// 31. coding_questions
export const codingQuestions = pgTable(
  'coding_questions',
  {
    id: serial('id').primaryKey(),
    userId: integer('user_id')
      .references(() => users.id, { onDelete: 'cascade' })
      .notNull(),
    language: text('language').notNull().default('python'),
    topic: text('topic').notNull(),
    difficulty: text('difficulty').notNull().default('medium'),
    title: text('title').notNull(),
    problemStatement: text('problem_statement').notNull(),
    constraintsText: text('constraints_text').notNull().default(''),
    sampleInput: text('sample_input').notNull().default(''),
    sampleOutput: text('sample_output').notNull().default(''),
    hint: text('hint').notNull().default(''),
    solutionCode: text('solution_code').notNull().default(''),
    stepByStepExplanation: text('step_by_step_explanation').notNull().default(''),
    completed: boolean('completed').notNull().default(false),
    createdAt: timestamp('created_at').defaultNow().notNull(),
  },
  (table) => [index('coding_questions_user_idx').on(table.userId)]
);

// 32. learning_points
export const learningPoints = pgTable(
  'learning_points',
  {
    id: serial('id').primaryKey(),
    userId: integer('user_id')
      .references(() => users.id, { onDelete: 'cascade' })
      .notNull(),
    points: integer('points').notNull(),
    eventType: text('event_type').notNull(),
    referenceKey: text('reference_key').notNull(),
    description: text('description').notNull(),
    createdAt: timestamp('created_at').defaultNow().notNull(),
  },
  (table) => [
    index('learning_points_user_idx').on(table.userId),
    uniqueIndex('learning_points_ref_idx').on(table.userId, table.referenceKey),
  ]
);

// 33. achievements
export const achievements = pgTable(
  'achievements',
  {
    id: serial('id').primaryKey(),
    userId: integer('user_id')
      .references(() => users.id, { onDelete: 'cascade' })
      .notNull(),
    badgeKey: text('badge_key').notNull(),
    title: text('title').notNull(),
    description: text('description').notNull(),
    category: text('category').notNull().default('milestone'),
    pointsBonus: integer('points_bonus').notNull().default(25),
    earnedAt: timestamp('earned_at').defaultNow().notNull(),
  },
  (table) => [
    index('achievements_user_idx').on(table.userId),
    uniqueIndex('achievements_badge_idx').on(table.userId, table.badgeKey),
  ]
);

// 34. student_streaks
export const studentStreaks = pgTable('student_streaks', {
  id: serial('id').primaryKey(),
  userId: integer('user_id')
    .references(() => users.id, { onDelete: 'cascade' })
    .notNull()
    .unique(),
  currentStreak: integer('current_streak').notNull().default(0),
  longestStreak: integer('longest_streak').notNull().default(0),
  lastActiveDate: text('last_active_date').notNull().default(''),
  weeklyGoalPoints: integer('weekly_goal_points').notNull().default(250),
  totalPoints: integer('total_points').notNull().default(0),
  level: integer('level').notNull().default(1),
  updatedAt: timestamp('updated_at').defaultNow().notNull(),
});

// 35. exam_syllabi
export const examSyllabi = pgTable(
  'exam_syllabi',
  {
    id: serial('id').primaryKey(),
    userId: integer('user_id')
      .references(() => users.id, { onDelete: 'cascade' })
      .notNull(),
    subjectId: integer('subject_id').references(() => subjects.id, { onDelete: 'set null' }),
    subjectName: text('subject_name').notNull(),
    examDate: text('exam_date').notNull().default(''),
    targetScore: integer('target_score').notNull().default(80),
    readinessScore: real('readiness_score').notNull().default(0),
    readinessSummary: text('readiness_summary').notNull().default(''),
    revisionPlanJson: jsonb('revision_plan_json')
      .$type<Array<{ day: string; focusTopics: string[]; strategy: string; hours: number }>>()
      .notNull()
      .default([]),
    importantTopicsJson: jsonb('important_topics_json').$type<string[]>().notNull().default([]),
    createdAt: timestamp('created_at').defaultNow().notNull(),
    updatedAt: timestamp('updated_at').defaultNow().notNull(),
  },
  (table) => [index('exam_syllabi_user_idx').on(table.userId)]
);

// 36. exam_topics
export const examTopics = pgTable(
  'exam_topics',
  {
    id: serial('id').primaryKey(),
    syllabusId: integer('syllabus_id')
      .references(() => examSyllabi.id, { onDelete: 'cascade' })
      .notNull(),
    userId: integer('user_id')
      .references(() => users.id, { onDelete: 'cascade' })
      .notNull(),
    unitName: text('unit_name').notNull().default('Unit 1'),
    topicName: text('topic_name').notNull(),
    weightage: text('weightage').notNull().default('medium'), // 'low' | 'medium' | 'high'
    isImportant: boolean('is_important').notNull().default(false),
    completed: boolean('completed').notNull().default(false),
    notes: text('notes').notNull().default(''),
    updatedAt: timestamp('updated_at').defaultNow().notNull(),
  },
  (table) => [
    index('exam_topics_syllabus_idx').on(table.syllabusId),
    index('exam_topics_user_idx').on(table.userId),
  ]
);

// 37. mock_tests
export const mockTests = pgTable(
  'mock_tests',
  {
    id: serial('id').primaryKey(),
    userId: integer('user_id')
      .references(() => users.id, { onDelete: 'cascade' })
      .notNull(),
    syllabusId: integer('syllabus_id').references(() => examSyllabi.id, { onDelete: 'set null' }),
    subjectId: integer('subject_id').references(() => subjects.id, { onDelete: 'set null' }),
    subjectName: text('subject_name').notNull(),
    title: text('title').notNull(),
    durationMinutes: integer('duration_minutes').notNull().default(20),
    totalQuestions: integer('total_questions').notNull().default(8),
    questionsJson: jsonb('questions_json')
      .$type<
        Array<{
          index: number;
          topic: string;
          questionText: string;
          options: string[];
          correctIndex: number;
          explanation: string;
        }>
      >()
      .notNull()
      .default([]),
    createdAt: timestamp('created_at').defaultNow().notNull(),
  },
  (table) => [index('mock_tests_user_idx').on(table.userId)]
);

// 38. mock_test_attempts
export const mockTestAttempts = pgTable(
  'mock_test_attempts',
  {
    id: serial('id').primaryKey(),
    mockTestId: integer('mock_test_id')
      .references(() => mockTests.id, { onDelete: 'cascade' })
      .notNull(),
    userId: integer('user_id')
      .references(() => users.id, { onDelete: 'cascade' })
      .notNull(),
    score: integer('score').notNull().default(0),
    totalQuestions: integer('total_questions').notNull().default(8),
    percentage: real('percentage').notNull().default(0),
    timeTakenSeconds: integer('time_taken_seconds').notNull().default(0),
    answersJson: jsonb('answers_json')
      .$type<Array<{ questionIndex: number; selectedIndex: number; isCorrect: boolean }>>()
      .notNull()
      .default([]),
    weakTopicsJson: jsonb('weak_topics_json').$type<string[]>().notNull().default([]),
    completedAt: timestamp('completed_at').defaultNow().notNull(),
  },
  (table) => [
    index('mock_test_attempts_user_idx').on(table.userId),
    index('mock_test_attempts_test_idx').on(table.mockTestId),
  ]
);

// 39. voice_interaction_logs
export const voiceInteractionLogs = pgTable(
  'voice_interaction_logs',
  {
    id: serial('id').primaryKey(),
    userId: integer('user_id')
      .references(() => users.id, { onDelete: 'cascade' })
      .notNull(),
    transcript: text('transcript').notNull(),
    aiResponse: text('ai_response').notNull(),
    inputMode: text('input_mode').notNull().default('voice'), // 'voice' | 'text'
    ttsUsed: boolean('tts_used').notNull().default(false),
    subjectName: text('subject_name').notNull().default('General'),
    createdAt: timestamp('created_at').defaultNow().notNull(),
  },
  (table) => [index('voice_logs_user_idx').on(table.userId)]
);

// 40. student_learning_profiles
export const studentLearningProfiles = pgTable('student_learning_profiles', {
  id: serial('id').primaryKey(),
  userId: integer('user_id')
    .references(() => users.id, { onDelete: 'cascade' })
    .notNull()
    .unique(),
  overallProgressScore: real('overall_progress_score').notNull().default(0),
  academicPerformanceScore: real('academic_performance_score').notNull().default(0),
  learningConsistencyScore: real('learning_consistency_score').notNull().default(0),
  totalStudyHours: real('total_study_hours').notNull().default(0),
  completedTopicsCount: integer('completed_topics_count').notNull().default(0),
  inProgressTopicsCount: integer('in_progress_topics_count').notNull().default(0),
  revisionTopicsCount: integer('revision_topics_count').notNull().default(0),
  totalQuizzesAttempted: integer('total_quizzes_attempted').notNull().default(0),
  avgQuizAccuracy: real('avg_quiz_accuracy').notNull().default(0),
  strongSubjectsJson: jsonb('strong_subjects_json')
    .$type<Array<{ subjectName: string; score: number; topicsCount: number }>>()
    .notNull()
    .default([]),
  weakSubjectsJson: jsonb('weak_subjects_json')
    .$type<Array<{ subjectName: string; score: number; reason: string }>>()
    .notNull()
    .default([]),
  configurableWeightsJson: jsonb('configurable_weights_json')
    .$type<{
      quizAccuracy: number;
      recentPerformance: number;
      revisionPerformance: number;
      topicCompletion: number;
    }>()
    .notNull()
    .default({
      quizAccuracy: 0.5,
      recentPerformance: 0.25,
      revisionPerformance: 0.15,
      topicCompletion: 0.1,
    }),
  analysisMetadataJson: jsonb('analysis_metadata_json')
    .$type<{
      engineMode: string;
      minimumQuizEvidenceMet: boolean;
      sklearnUsed: boolean;
      dataPointsAnalyzed: number;
    }>()
    .notNull()
    .default({
      engineMode: 'weighted_statistical',
      minimumQuizEvidenceMet: false,
      sklearnUsed: false,
      dataPointsAnalyzed: 0,
    }),
  lastAnalyzedAt: timestamp('last_analyzed_at'),
  createdAt: timestamp('created_at').defaultNow().notNull(),
  updatedAt: timestamp('updated_at').defaultNow().notNull(),
});

// 41. topic_performance
export const topicPerformance = pgTable(
  'topic_performance',
  {
    id: serial('id').primaryKey(),
    userId: integer('user_id')
      .references(() => users.id, { onDelete: 'cascade' })
      .notNull(),
    subjectId: integer('subject_id').references(() => subjects.id, { onDelete: 'set null' }),
    subjectName: text('subject_name').notNull(),
    topicName: text('topic_name').notNull(),
    attemptsCount: integer('attempts_count').notNull().default(0),
    correctAnswers: integer('correct_answers').notNull().default(0),
    totalQuestionsAnswered: integer('total_questions_answered').notNull().default(0),
    repeatedMistakeCount: integer('repeated_mistake_count').notNull().default(0),
    quizAccuracy: real('quiz_accuracy').notNull().default(0),
    recentPerformance: real('recent_performance').notNull().default(0),
    revisionPerformance: real('revision_performance').notNull().default(0),
    topicCompletionPct: real('topic_completion_pct').notNull().default(0),
    masteryScore: real('mastery_score').notNull().default(0),
    classification: text('classification').notNull().default('Not Started'), // 'Strong' | 'Good' | 'Developing' | 'Needs Improvement' | 'Not Started'
    classificationReason: text('classification_reason').notNull().default(''),
    revisionPriority: real('revision_priority').notNull().default(0),
    improvementTrend: text('improvement_trend').notNull().default('insufficient_data'), // 'improving' | 'stable' | 'declining' | 'insufficient_data'
    trendSlope: real('trend_slope').notNull().default(0),
    practiceRequirement: text('practice_requirement').notNull().default('standard'), // 'high' | 'medium' | 'low' | 'standard'
    lastPracticedAt: timestamp('last_practiced_at'),
    createdAt: timestamp('created_at').defaultNow().notNull(),
    updatedAt: timestamp('updated_at').defaultNow().notNull(),
  },
  (table) => [
    index('topic_perf_user_idx').on(table.userId),
    uniqueIndex('topic_perf_unique_idx').on(table.userId, table.subjectName, table.topicName),
  ]
);

// 42. learning_recommendations
export const learningRecommendations = pgTable(
  'learning_recommendations',
  {
    id: serial('id').primaryKey(),
    userId: integer('user_id')
      .references(() => users.id, { onDelete: 'cascade' })
      .notNull(),
    subjectId: integer('subject_id').references(() => subjects.id, { onDelete: 'set null' }),
    subjectName: text('subject_name').notNull(),
    topicName: text('topic_name').notNull(),
    recommendedAction: text('recommended_action').notNull(),
    reason: text('reason').notNull(),
    priority: text('priority').notNull().default('medium'), // 'high' | 'medium' | 'low'
    suggestedDurationMinutes: integer('suggested_duration_minutes').notNull().default(30),
    expectedOutcome: text('expected_outcome').notNull(),
    status: text('status').notNull().default('active'), // 'active' | 'completed' | 'dismissed'
    sourceEngine: text('source_engine').notNull().default('rule_engine'), // 'rule_engine' | 'gemini'
    dedupKey: text('dedup_key').notNull(),
    completedAt: timestamp('completed_at'),
    createdAt: timestamp('created_at').defaultNow().notNull(),
    updatedAt: timestamp('updated_at').defaultNow().notNull(),
  },
  (table) => [
    index('learning_recs_user_idx').on(table.userId),
    index('learning_recs_dedup_idx').on(table.userId, table.dedupKey),
  ]
);

// 43. learning_roadmaps
export const learningRoadmaps = pgTable(
  'learning_roadmaps',
  {
    id: serial('id').primaryKey(),
    userId: integer('user_id')
      .references(() => users.id, { onDelete: 'cascade' })
      .notNull(),
    subjectId: integer('subject_id').references(() => subjects.id, { onDelete: 'set null' }),
    subjectName: text('subject_name').notNull(),
    title: text('title').notNull(),
    status: text('status').notNull().default('draft'), // 'draft' | 'approved' | 'active' | 'completed'
    dailyAvailabilityHours: real('daily_availability_hours').notNull().default(2),
    targetCompletionDate: text('target_completion_date').notNull().default(''),
    progressPct: real('progress_pct').notNull().default(0),
    approvedAt: timestamp('approved_at'),
    createdAt: timestamp('created_at').defaultNow().notNull(),
    updatedAt: timestamp('updated_at').defaultNow().notNull(),
  },
  (table) => [index('learning_roadmaps_user_idx').on(table.userId)]
);

// 44. roadmap_topics
export const roadmapTopics = pgTable(
  'roadmap_topics',
  {
    id: serial('id').primaryKey(),
    roadmapId: integer('roadmap_id')
      .references(() => learningRoadmaps.id, { onDelete: 'cascade' })
      .notNull(),
    userId: integer('user_id')
      .references(() => users.id, { onDelete: 'cascade' })
      .notNull(),
    topicName: text('topic_name').notNull(),
    sequenceOrder: integer('sequence_order').notNull().default(1),
    prerequisiteTopic: text('prerequisite_topic').notNull().default(''),
    masteryStatus: text('mastery_status').notNull().default('Not Started'), // 'Strong' | 'Good' | 'Developing' | 'Needs Improvement' | 'Not Started'
    priorityLevel: text('priority_level').notNull().default('medium'), // 'high' | 'medium' | 'low'
    estimatedHours: real('estimated_hours').notNull().default(2),
    completed: boolean('completed').notNull().default(false),
    targetDate: text('target_date').notNull().default(''),
    notes: text('notes').notNull().default(''),
    createdAt: timestamp('created_at').defaultNow().notNull(),
    updatedAt: timestamp('updated_at').defaultNow().notNull(),
  },
  (table) => [
    index('roadmap_topics_roadmap_idx').on(table.roadmapId),
    index('roadmap_topics_user_idx').on(table.userId),
  ]
);

// 45. learning_analysis_history
export const learningAnalysisHistory = pgTable(
  'learning_analysis_history',
  {
    id: serial('id').primaryKey(),
    userId: integer('user_id')
      .references(() => users.id, { onDelete: 'cascade' })
      .notNull(),
    triggerSource: text('trigger_source').notNull().default('manual'), // 'manual' | 'quiz_submitted' | 'revision_completed' | 'scheduled'
    engineMode: text('engine_mode').notNull().default('weighted_statistical'),
    overallScore: real('overall_score').notNull().default(0),
    consistencyScore: real('consistency_score').notNull().default(0),
    topicsAnalyzed: integer('topics_analyzed').notNull().default(0),
    weakTopicsDetected: integer('weak_topics_detected').notNull().default(0),
    summaryJson: jsonb('summary_json')
      .$type<{
        strongCount: number;
        goodCount: number;
        developingCount: number;
        needsImprovementCount: number;
        notStartedCount: number;
        notes: string;
      }>()
      .notNull()
      .default({
        strongCount: 0,
        goodCount: 0,
        developingCount: 0,
        needsImprovementCount: 0,
        notStartedCount: 0,
        notes: '',
      }),
    createdAt: timestamp('created_at').defaultNow().notNull(),
  },
  (table) => [index('learning_analysis_hist_user_idx').on(table.userId)]
);

// 46. revision_sessions
export const revisionSessions = pgTable(
  'revision_sessions',
  {
    id: serial('id').primaryKey(),
    userId: integer('user_id')
      .references(() => users.id, { onDelete: 'cascade' })
      .notNull(),
    subjectId: integer('subject_id').references(() => subjects.id, { onDelete: 'set null' }),
    subjectName: text('subject_name').notNull(),
    topicName: text('topic_name').notNull(),
    intervalStep: integer('interval_step').notNull().default(1),
    intervalDays: integer('interval_days').notNull().default(1),
    scheduledDate: text('scheduled_date').notNull(), // YYYY-MM-DD
    status: text('status').notNull().default('scheduled'), // 'scheduled' | 'completed' | 'skipped'
    preRevisionScore: real('pre_revision_score').notNull().default(0),
    postRevisionScore: real('post_revision_score'),
    effectivenessNote: text('effectiveness_note').notNull().default(''),
    taskId: integer('task_id').references(() => tasks.id, { onDelete: 'set null' }),
    completedAt: timestamp('completed_at'),
    createdAt: timestamp('created_at').defaultNow().notNull(),
    updatedAt: timestamp('updated_at').defaultNow().notNull(),
  },
  (table) => [
    index('revision_sessions_user_idx').on(table.userId),
    index('revision_sessions_date_idx').on(table.userId, table.scheduledDate),
  ]
);

// 47. learning_progress_snapshots
export const learningProgressSnapshots = pgTable(
  'learning_progress_snapshots',
  {
    id: serial('id').primaryKey(),
    userId: integer('user_id')
      .references(() => users.id, { onDelete: 'cascade' })
      .notNull(),
    snapshotDate: text('snapshot_date').notNull(), // YYYY-MM-DD
    overallProgressScore: real('overall_progress_score').notNull().default(0),
    academicPerformanceScore: real('academic_performance_score').notNull().default(0),
    avgQuizAccuracy: real('avg_quiz_accuracy').notNull().default(0),
    totalStudyHours: real('total_study_hours').notNull().default(0),
    consistencyScore: real('consistency_score').notNull().default(0),
    completedTopicsCount: integer('completed_topics_count').notNull().default(0),
    weakTopicsCount: integer('weak_topics_count').notNull().default(0),
    createdAt: timestamp('created_at').defaultNow().notNull(),
  },
  (table) => [
    index('progress_snapshots_user_idx').on(table.userId),
    uniqueIndex('progress_snapshots_day_idx').on(table.userId, table.snapshotDate),
  ]
);

// 48. learning_insights
export const learningInsights = pgTable(
  'learning_insights',
  {
    id: serial('id').primaryKey(),
    userId: integer('user_id')
      .references(() => users.id, { onDelete: 'cascade' })
      .notNull(),
    title: text('title').notNull(),
    explanation: text('explanation').notNull(),
    subjectName: text('subject_name').notNull().default('General'),
    topicName: text('topic_name').notNull().default(''),
    insightType: text('insight_type').notNull().default('improvement'), // 'improvement' | 'decline' | 'consistency' | 'imbalance' | 'milestone'
    supportingMetricsJson: jsonb('supporting_metrics_json')
      .$type<Record<string, string | number>>()
      .notNull()
      .default({}),
    recommendedAction: text('recommended_action').notNull(),
    isRead: boolean('is_read').notNull().default(false),
    createdAt: timestamp('created_at').defaultNow().notNull(),
    updatedAt: timestamp('updated_at').defaultNow().notNull(),
  },
  (table) => [index('learning_insights_user_idx').on(table.userId)]
);

// 49. weekly_learning_reports
export const weeklyLearningReports = pgTable(
  'weekly_learning_reports',
  {
    id: serial('id').primaryKey(),
    userId: integer('user_id')
      .references(() => users.id, { onDelete: 'cascade' })
      .notNull(),
    weekStartDate: text('week_start_date').notNull(),
    weekEndDate: text('week_end_date').notNull(),
    totalStudyHours: real('total_study_hours').notNull().default(0),
    completedTopicsCount: integer('completed_topics_count').notNull().default(0),
    avgQuizAccuracy: real('avg_quiz_accuracy').notNull().default(0),
    strongestSubject: text('strongest_subject').notNull().default('N/A'),
    weakestSubject: text('weakest_subject').notNull().default('N/A'),
    improvedTopicsJson: jsonb('improved_topics_json').$type<string[]>().notNull().default([]),
    revisionNeededTopicsJson: jsonb('revision_needed_topics_json')
      .$type<string[]>()
      .notNull()
      .default([]),
    completedGoalsCount: integer('completed_goals_count').notNull().default(0),
    pendingGoalsCount: integer('pending_goals_count').notNull().default(0),
    recommendationsJson: jsonb('recommendations_json').$type<string[]>().notNull().default([]),
    reportNarrative: text('report_narrative').notNull(),
    createdAt: timestamp('created_at').defaultNow().notNull(),
  },
  (table) => [index('weekly_learning_reports_user_idx').on(table.userId)]
);

// 50. learning_coach_conversations
export const learningCoachConversations = pgTable(
  'learning_coach_conversations',
  {
    id: serial('id').primaryKey(),
    userId: integer('user_id')
      .references(() => users.id, { onDelete: 'cascade' })
      .notNull(),
    title: text('title').notNull(),
    createdAt: timestamp('created_at').defaultNow().notNull(),
    updatedAt: timestamp('updated_at').defaultNow().notNull(),
  },
  (table) => [index('coach_conversations_user_idx').on(table.userId)]
);

// 51. learning_coach_messages
export const learningCoachMessages = pgTable(
  'learning_coach_messages',
  {
    id: serial('id').primaryKey(),
    conversationId: integer('conversation_id')
      .references(() => learningCoachConversations.id, { onDelete: 'cascade' })
      .notNull(),
    role: text('role').notNull(), // 'user' | 'assistant'
    content: text('content').notNull(),
    suggestedFollowUpsJson: jsonb('suggested_follow_ups_json')
      .$type<string[]>()
      .notNull()
      .default([]),
    referencedSourcesJson: jsonb('referenced_sources_json')
      .$type<Array<{ type: string; label: string; detail?: string }>>()
      .notNull()
      .default([]),
    createdAt: timestamp('created_at').defaultNow().notNull(),
  },
  (table) => [index('coach_messages_conv_idx').on(table.conversationId)]
);

// Relations
export const usersRelations = relations(users, ({ one, many }) => ({
  role: one(roles, { fields: [users.roleId], references: [roles.id] }),
  documents: many(documents),
  tasks: many(tasks),
  studyPlans: many(studyPlans),
  quizzes: many(quizzes),
  notifications: many(notifications),
  activityLogs: many(activityLogs),
  automationRules: many(automationRules),
  automationRuns: many(automationRuns),
  weeklyReports: many(weeklyReports),
  revisionQueue: many(revisionQueue),
  attendanceSubjects: many(attendanceSubjects),
  attendanceRecords: many(attendanceRecords),
  resumes: many(resumes),
  codingSessions: many(codingSessions),
  codingQuestions: many(codingQuestions),
  learningPoints: many(learningPoints),
  achievements: many(achievements),
  examSyllabi: many(examSyllabi),
  mockTests: many(mockTests),
  voiceInteractionLogs: many(voiceInteractionLogs),
  learningProfile: one(studentLearningProfiles),
  topicPerformances: many(topicPerformance),
  learningRecommendations: many(learningRecommendations),
  learningRoadmaps: many(learningRoadmaps),
  learningAnalysisHistory: many(learningAnalysisHistory),
  revisionSessions: many(revisionSessions),
  learningProgressSnapshots: many(learningProgressSnapshots),
  learningInsights: many(learningInsights),
  weeklyLearningReports: many(weeklyLearningReports),
  learningCoachConversations: many(learningCoachConversations),
}));

export const documentsRelations = relations(documents, ({ one, many }) => ({
  owner: one(users, { fields: [documents.userId], references: [users.id] }),
  subject: one(subjects, { fields: [documents.subjectId], references: [subjects.id] }),
  chunks: many(documentChunks),
  summaries: many(summaries),
}));

export const quizzesRelations = relations(quizzes, ({ many }) => ({
  questions: many(quizQuestions),
  attempts: many(quizAttempts),
}));

export const studyPlansRelations = relations(studyPlans, ({ many }) => ({
  sessions: many(studySessions),
}));

export const learningRoadmapsRelations = relations(learningRoadmaps, ({ many }) => ({
  topics: many(roadmapTopics),
}));

export const learningCoachConversationsRelations = relations(
  learningCoachConversations,
  ({ many }) => ({
    messages: many(learningCoachMessages),
  })
);

