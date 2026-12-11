import { eq } from 'drizzle-orm';
import { db } from '../../src/db/index.ts';
import {
  activityLogs,
  announcements,
  assignments,
  notifications,
  quizAttempts,
  quizQuestions,
  quizResponses,
  quizzes,
  studentSubjects,
  studyPlans,
  studySessions,
  subjects,
  tasks,
  users,
} from '../../src/db/schema.ts';
import type { DbUserContext } from '../middleware/auth.ts';

function offsetIsoDate(days: number): string {
  const d = new Date();
  d.setDate(d.getDate() + days);
  return d.toISOString().slice(0, 10);
}

export async function ensureDefaultSubjects(facultyOwnerId?: number) {
  const existing = await db.select().from(subjects);
  if (existing.length > 0) return existing;

  const catalog = [
    {
      code: 'CS301',
      name: 'Database Management Systems',
      semester: 'Semester 6',
      credits: 4,
      difficulty: 'medium',
      description: 'Relational algebra, SQL, B+ Trees, normalization, and ACID transactions.',
    },
    {
      code: 'CS302',
      name: 'Operating Systems',
      semester: 'Semester 6',
      credits: 4,
      difficulty: 'hard',
      description: 'Process scheduling, synchronization, deadlocks, virtual memory, and file systems.',
    },
    {
      code: 'CS303',
      name: 'Design & Analysis of Algorithms',
      semester: 'Semester 6',
      credits: 4,
      difficulty: 'hard',
      description: 'Divide-and-conquer, greedy, dynamic programming, graph algorithms, and NP-completeness.',
    },
    {
      code: 'CS304',
      name: 'Computer Networks',
      semester: 'Semester 6',
      credits: 3,
      difficulty: 'medium',
      description: 'OSI/TCP-IP stack, routing protocols, congestion control, and DNS/HTTP.',
    },
    {
      code: 'DS305',
      name: 'Machine Learning Foundations',
      semester: 'Semester 6',
      credits: 4,
      difficulty: 'medium',
      description: 'Regression, classification, decision trees, clustering, and model evaluation.',
    },
  ];

  const inserted = await db
    .insert(subjects)
    .values(
      catalog.map((s) => ({
        ...s,
        facultyUserId: facultyOwnerId ?? null,
      }))
    )
    .onConflictDoNothing()
    .returning();

  return inserted.length > 0 ? inserted : await db.select().from(subjects);
}

export async function seedUserDemoWorkspace(user: DbUserContext): Promise<void> {
  const subjectRows = await ensureDefaultSubjects(user.id);
  const dbms = subjectRows.find((s) => s.code === 'CS301') ?? subjectRows[0];
  const os = subjectRows.find((s) => s.code === 'CS302') ?? subjectRows[1] ?? dbms;
  const daa = subjectRows.find((s) => s.code === 'CS303') ?? subjectRows[2] ?? dbms;
  const cn = subjectRows.find((s) => s.code === 'CS304') ?? subjectRows[3] ?? dbms;

  // Enroll student in default subjects with exam dates
  const enrollments = [
    { subjectId: dbms.id, examDate: offsetIsoDate(14), targetGrade: 'A+' },
    { subjectId: os.id, examDate: offsetIsoDate(7), targetGrade: 'A' },
    { subjectId: daa.id, examDate: offsetIsoDate(10), targetGrade: 'A' },
    { subjectId: cn.id, examDate: offsetIsoDate(18), targetGrade: 'A' },
  ];

  for (const enr of enrollments) {
    await db
      .insert(studentSubjects)
      .values({ userId: user.id, ...enr })
      .onConflictDoNothing();
  }

  // Only seed tasks/quizzes/plans once per user
  if (user.seededDemo) return;

  // Seed assignments (faculty authored)
  const existingAssignments = await db.select().from(assignments).limit(1);
  let seededAssignmentId: number | null = existingAssignments[0]?.id ?? null;
  if (existingAssignments.length === 0) {
    const insertedAssignments = await db
      .insert(assignments)
      .values([
        {
          subjectId: os.id,
          createdByUserId: user.id,
          title: 'Banker’s Algorithm Deadlock Avoidance Lab',
          description: 'Implement safety algorithm and resource-request handler with test matrix.',
          dueDate: offsetIsoDate(2),
          maxMarks: 25,
        },
        {
          subjectId: dbms.id,
          createdByUserId: user.id,
          title: 'BCNF Normalization & Indexing Report',
          description: 'Decompose library management schema to BCNF and benchmark B+ Tree queries.',
          dueDate: offsetIsoDate(5),
          maxMarks: 20,
        },
      ])
      .returning();
    seededAssignmentId = insertedAssignments[0]?.id ?? null;
  }

  // Seed student tasks
  await db.insert(tasks).values([
    {
      userId: user.id,
      subjectId: os.id,
      assignmentId: seededAssignmentId,
      subjectName: os.name,
      title: 'Complete Banker’s Algorithm Deadlock Lab',
      description: 'Verify safe sequence output for 5 processes and 3 resource types.',
      dueDate: offsetIsoDate(2),
      priority: 'high',
      status: 'pending',
    },
    {
      userId: user.id,
      subjectId: daa.id,
      subjectName: daa.name,
      title: 'Solve Dynamic Programming Knapsack & LCS Problem Set',
      description: 'Submit complexity proof and bottom-up tabulation implementation.',
      dueDate: offsetIsoDate(4),
      priority: 'medium',
      status: 'pending',
    },
    {
      userId: user.id,
      subjectId: dbms.id,
      subjectName: dbms.name,
      title: 'ER-to-Relational Mapping Exercise',
      description: 'Completed schema diagram and foreign key constraints.',
      dueDate: offsetIsoDate(-1),
      priority: 'medium',
      status: 'completed',
    },
  ]);

  // Seed 3 quizzes (DBMS 85% / OS 40% / DAA 60%) so Adaptive Learning Engine shows real priority ranking
  const quizSeeds = [
    {
      subject: dbms,
      topic: 'Normalization & ACID Transactions',
      score: 4,
      total: 5, // 80%
      questions: [
        {
          q: 'Which normal form eliminates transitive functional dependencies?',
          opts: ['1NF', '2NF', '3NF', 'Unnormalized'],
          ans: 2,
          exp: 'Third Normal Form (3NF) removes transitive dependencies of non-prime attributes on candidate keys.',
        },
        {
          q: 'Which ACID property guarantees committed changes survive system crashes?',
          opts: ['Atomicity', 'Consistency', 'Isolation', 'Durability'],
          ans: 3,
          exp: 'Durability ensures committed transactions persist permanently via write-ahead logs.',
        },
        {
          q: 'Two-Phase Locking (2PL) guarantees which property?',
          opts: ['Deadlock freedom', 'Conflict serializability', 'Starvation freedom', 'Zero rollback'],
          ans: 1,
          exp: 'Strict and basic 2PL ensure conflict serializable schedules.',
        },
        {
          q: 'B+ Trees store data pointers primarily in which nodes?',
          opts: ['Root node only', 'Internal nodes', 'Leaf nodes', 'Header block'],
          ans: 2,
          exp: 'In B+ Trees, all record pointers reside in linked leaf nodes for fast range scans.',
        },
        {
          q: 'A schedule is view serializable if it is view equivalent to a:',
          opts: ['Parallel schedule', 'Serial schedule', 'Cascading schedule', 'Deadlocked schedule'],
          ans: 1,
          exp: 'View serializability requires equivalence to some serial execution order.',
        },
      ],
    },
    {
      subject: os,
      topic: 'Virtual Memory & Page Replacement',
      score: 2,
      total: 5, // 40% -> Weak subject!
      questions: [
        {
          q: 'Belady’s Anomaly occurs in which page replacement algorithm?',
          opts: ['LRU', 'Optimal', 'FIFO', 'LFU'],
          ans: 2,
          exp: 'FIFO does not satisfy the stack property and can incur more page faults with more frames.',
        },
        {
          q: 'What hardware structure caches recent virtual-to-physical page translations?',
          opts: ['ALU', 'TLB', 'DMA Controller', 'MMU Stack'],
          ans: 1,
          exp: 'The Translation Lookaside Buffer (TLB) accelerates address translation.',
        },
        {
          q: 'Thrashing occurs when a process spends more time:',
          opts: ['Executing ALU ops', 'Paging than executing', 'Waiting on DNS', 'Compiling'],
          ans: 1,
          exp: 'Insufficient frames cause continuous page faults, leading to thrashing.',
        },
        {
          q: 'Which Coffman condition is broken by imposing a total ordering on resource types?',
          opts: ['Mutual Exclusion', 'Hold and Wait', 'No Preemption', 'Circular Wait'],
          ans: 3,
          exp: 'Ordered resource acquisition makes circular wait impossible.',
        },
        {
          q: 'In demand paging, a page fault triggers when the valid-invalid bit is:',
          opts: ['Valid', 'Invalid', 'Dirty', 'Locked'],
          ans: 1,
          exp: 'An invalid bit traps to the OS to fetch the page from secondary storage.',
        },
      ],
    },
    {
      subject: daa,
      topic: 'Graph Algorithms & Shortest Paths',
      score: 3,
      total: 5, // 60%
      questions: [
        {
          q: 'What is the time complexity of Dijkstra’s algorithm with a binary min-heap?',
          opts: ['O(V^2)', 'O((V + E) log V)', 'O(V E)', 'O(log V)'],
          ans: 1,
          exp: 'Using a binary heap yields O((V + E) log V) complexity.',
        },
        {
          q: 'Which algorithm detects negative-weight cycles in a directed graph?',
          opts: ['Prim’s', 'Kruskal’s', 'Bellman-Ford', 'BFS'],
          ans: 2,
          exp: 'Bellman-Ford detects negative cycles on the V-th relaxation pass.',
        },
        {
          q: 'Kruskal’s MST algorithm relies on which data structure for cycle detection?',
          opts: ['Trie', 'Disjoint Set Union', 'Segment Tree', 'Circular Queue'],
          ans: 1,
          exp: 'Union-Find (Disjoint Set Union) checks whether endpoints belong to different components.',
        },
        {
          q: 'Topological sorting is defined only for:',
          opts: ['Complete graphs', 'Directed Acyclic Graphs', 'Undirected trees', 'Bipartite graphs'],
          ans: 1,
          exp: 'Only Directed Acyclic Graphs (DAGs) have a valid linear ordering of vertices.',
        },
        {
          q: 'Floyd-Warshall computes all-pairs shortest paths in:',
          opts: ['O(V^2)', 'O(V^3)', 'O(E log V)', 'O(V + E)'],
          ans: 1,
          exp: 'Three nested loops over V vertices yield O(V^3) time.',
        },
      ],
    },
  ];

  for (const qz of quizSeeds) {
    const [quizRow] = await db
      .insert(quizzes)
      .values({
        userId: user.id,
        subjectId: qz.subject.id,
        subjectName: qz.subject.name,
        topic: qz.topic,
        difficulty: 'medium',
        totalQuestions: qz.total,
        timeLimitMinutes: 10,
      })
      .returning();

    const insertedQuestions = await db
      .insert(quizQuestions)
      .values(
        qz.questions.map((item, idx) => ({
          quizId: quizRow.id,
          questionIndex: idx,
          questionText: item.q,
          optionsJson: item.opts,
          correctIndex: item.ans,
          explanation: item.exp,
        }))
      )
      .returning();

    const pct = Math.round((qz.score / qz.total) * 100);
    const [attemptRow] = await db
      .insert(quizAttempts)
      .values({
        quizId: quizRow.id,
        userId: user.id,
        score: qz.score,
        totalQuestions: qz.total,
        percentage: pct,
        timeTakenSeconds: 210,
        status: 'completed',
        completedAt: new Date(),
      })
      .returning();

    await db.insert(quizResponses).values(
      insertedQuestions.map((qq, idx) => {
        const isCorrect = idx < qz.score;
        return {
          attemptId: attemptRow.id,
          questionId: qq.id,
          selectedIndex: isCorrect ? qq.correctIndex : (qq.correctIndex + 1) % 4,
          isCorrect,
        };
      })
    );
  }

  // Seed Study Plan & Sessions
  const [planRow] = await db
    .insert(studyPlans)
    .values({
      userId: user.id,
      title: 'Adaptive Mid-Term Sprint (Priority: Operating Systems)',
      dailyHours: 4,
      daysCount: 5,
      focusNotes: 'Extra allocation for Operating Systems (40% quiz accuracy) and DAA graphs.',
    })
    .returning();

  await db.insert(studySessions).values([
    {
      studyPlanId: planRow.id,
      subjectId: os.id,
      subjectName: os.name,
      dayLabel: 'Day 1',
      sessionDate: offsetIsoDate(0),
      topic: 'Virtual Memory, TLB & Page Replacement Policies',
      durationHours: 2,
      actualHours: 2,
      sessionType: 'Weak-Area Revision',
      breakSuggestion: '10-min break after 50 mins',
      priorityRank: 1,
      completed: true,
      notes: 'Focus on LRU vs FIFO page fault trace tables.',
    },
    {
      studyPlanId: planRow.id,
      subjectId: daa.id,
      subjectName: daa.name,
      dayLabel: 'Day 1',
      sessionDate: offsetIsoDate(0),
      topic: 'Dynamic Programming & Bellman-Ford Proofs',
      durationHours: 2,
      actualHours: 0,
      sessionType: 'Practice Problems',
      breakSuggestion: '15-min break after 60 mins',
      priorityRank: 2,
      completed: false,
      notes: 'Work through 3 negative-cycle relaxation examples.',
    },
    {
      studyPlanId: planRow.id,
      subjectId: dbms.id,
      subjectName: dbms.name,
      dayLabel: 'Day 2',
      sessionDate: offsetIsoDate(1),
      topic: 'Conflict Serializability & Two-Phase Locking',
      durationHours: 1.5,
      actualHours: 0,
      sessionType: 'Mock Revision',
      breakSuggestion: '10-min break after 45 mins',
      priorityRank: 3,
      completed: false,
      notes: 'Draw precedence graphs for sample interleaving schedules.',
    },
  ]);

  // Seed announcements
  const existingAnnouncements = await db.select().from(announcements).limit(1);
  if (existingAnnouncements.length === 0) {
    await db.insert(announcements).values([
      {
        subjectId: os.id,
        authorUserId: user.id,
        title: 'OS Mid-Term Syllabus & Lab Evaluation Schedule',
        body: 'Mid-term covers Units 1–3 (Scheduling, Deadlocks, Virtual Memory). Upload Banker’s Algorithm lab before deadline.',
        audience: 'students',
      },
      {
        subjectId: dbms.id,
        authorUserId: user.id,
        title: 'DBMS Reference Notes Available',
        body: 'Review BCNF decomposition and B+ Tree insertion cases in the PDF Intelligence workspace.',
        audience: 'all',
      },
    ]);
  }

  // Seed recent study activity logs for weekly analytics chart
  await db.insert(activityLogs).values([
    {
      userId: user.id,
      actionType: 'study_session',
      entityType: 'study_session',
      summary: 'Studied Operating Systems — Virtual Memory & Page Replacement (2.0h)',
      hoursLogged: 2.0,
      createdAt: new Date(Date.now() - 2 * 86400000),
    },
    {
      userId: user.id,
      actionType: 'study_session',
      entityType: 'study_session',
      summary: 'Studied DAA — Graph Algorithms & MST (2.5h)',
      hoursLogged: 2.5,
      createdAt: new Date(Date.now() - 1 * 86400000),
    },
    {
      userId: user.id,
      actionType: 'study_session',
      entityType: 'study_session',
      summary: 'Studied DBMS — BCNF Normalization & Indexing (1.5h)',
      hoursLogged: 1.5,
      createdAt: new Date(),
    },
  ]);

  // Seed initial notifications
  await db.insert(notifications).values([
    {
      userId: user.id,
      category: 'revision',
      title: 'Adaptive Priority Alert: Operating Systems',
      message: 'Your quiz accuracy in Operating Systems is 40%. Priority study blocks have been scheduled.',
      isRead: false,
    },
    {
      userId: user.id,
      category: 'deadline',
      title: 'Upcoming Assignment Due in 2 Days',
      message: 'Complete Banker’s Algorithm Deadlock Lab is due soon.',
      isRead: false,
    },
  ]);

  await db
    .update(users)
    .set({ seededDemo: true, updatedAt: new Date() })
    .where(eq(users.id, user.id));
}
