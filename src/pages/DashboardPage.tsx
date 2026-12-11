import React, { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  AlertCircle,
  ArrowRight,
  Award,
  BookOpen,
  BrainCircuit,
  Briefcase,
  CalendarCheck,
  CalendarDays,
  CheckCircle2,
  ClipboardCheck,
  Code2,
  Database,
  FileText,
  Flame,
  Megaphone,
  Sparkles,
  TrendingUp,
  Workflow,
} from 'lucide-react';
import {
  Bar,
  BarChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { useAuth } from '../context/AuthContext';
import { apiClient } from '../services/apiClient';
import type { AnalyticsOverview, TaskItem } from '../types';

export function DashboardPage() {
  const { dbUser, guestPrefs, enrollments, announcements, seedDemoWorkspace } = useAuth();
  const [overview, setOverview] = useState<AnalyticsOverview | null>(null);
  const [tasks, setTasks] = useState<TaskItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [seeding, setSeeding] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const loadData = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [ov, tRes] = await Promise.all([
        apiClient.getAnalyticsOverview(),
        apiClient.listTasks(),
      ]);
      setOverview(ov);
      setTasks(tRes.tasks);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load dashboard.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  const handleSeedDemo = async () => {
    setSeeding(true);
    setError(null);
    try {
      await seedDemoWorkspace();
      await loadData();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to seed demonstration data.');
    } finally {
      setSeeding(false);
    }
  };

  if (loading) {
    return (
      <div className="space-y-6 animate-pulse">
        <div className="h-24 rounded-xl bg-[#111827] border border-slate-800" />
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
          {[1, 2, 3, 4].map((i) => (
            <div key={i} className="h-28 rounded-xl bg-[#111827] border border-slate-800" />
          ))}
        </div>
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
          <div className="h-72 rounded-xl bg-[#111827] border border-slate-800" />
          <div className="h-72 rounded-xl bg-[#111827] border border-slate-800" />
        </div>
      </div>
    );
  }

  const upcomingTasks = tasks.filter((t) => t.status === 'pending').slice(0, 5);
  const upcomingExams = enrollments
    .filter((e) => e.examDate)
    .sort((a, b) => a.examDate.localeCompare(b.examDate))
    .slice(0, 4);

  const kpis = overview?.kpis;
  const att = overview?.attendance;
  const gam = overview?.gamification;
  const career = overview?.career;
  const coding = overview?.coding;
  const examPrep = overview?.examPrep;
  const recentRuns = overview?.recentAutomationRuns ?? [];

  const isEmpty =
    (kpis?.completedQuizzes ?? 0) === 0 &&
    (kpis?.pendingTasks ?? 0) === 0 &&
    (kpis?.completedTasks ?? 0) === 0;

  const safeAvatar = guestPrefs.photoURL.startsWith('https://') ? guestPrefs.photoURL : '';
  const displayName = dbUser?.displayName || guestPrefs.displayName || 'Guest Student';

  return (
    <div className="space-y-6">
      {/* Welcome Banner */}
      <section className="bg-[#111827] border border-slate-800/90 rounded-xl p-6 flex flex-col lg:flex-row lg:items-center justify-between gap-4">
        <div className="flex items-start sm:items-center gap-4">
          {safeAvatar ? (
            <img
              src={safeAvatar}
              alt={displayName}
              referrerPolicy="no-referrer"
              className="w-12 h-12 rounded-full object-cover border border-blue-500/40 shrink-0"
            />
          ) : (
            <div className="w-12 h-12 rounded-full bg-blue-600/20 border border-blue-500/40 flex items-center justify-center text-base font-semibold text-blue-300 shrink-0">
              {displayName.slice(0, 1).toUpperCase()}
            </div>
          )}
          <div>
            <p className="text-xs font-medium text-blue-400">
              Guest Mode · {dbUser?.branch ?? guestPrefs.branch} ·{' '}
              {dbUser?.semester ?? guestPrefs.semester}
            </p>
            <h2 className="mt-1 font-display text-2xl font-semibold text-slate-50">
              Welcome back, {displayName}
            </h2>
            <p className="mt-1 text-xs text-slate-400">
              Daily target:{' '}
              <span className="text-slate-200 font-mono tabular-nums">
                {dbUser?.dailyStudyGoalHours ?? guestPrefs.dailyStudyGoalHours}h/day
              </span>{' '}
              · Quiz avg:{' '}
              <span className="text-slate-200 font-mono tabular-nums">
                {kpis?.avgQuizScore ?? 0}%
              </span>
              {gam ? (
                <>
                  {' '}
                  · Level{' '}
                  <span className="text-slate-200 font-mono tabular-nums">{gam.level}</span> (
                  <span className="text-amber-300 font-mono tabular-nums">{gam.totalPoints} pts</span>)
                </>
              ) : null}
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-3">
          {!dbUser?.seededDemo || isEmpty ? (
            <button
              type="button"
              disabled={seeding}
              onClick={() => void handleSeedDemo()}
              className="inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-violet-600/20 hover:bg-violet-600/30 border border-violet-500/40 text-violet-200 text-xs font-medium transition-colors disabled:opacity-60 whitespace-nowrap"
            >
              <Database className="w-3.5 h-3.5" />
              <span>{seeding ? 'Loading Dataset...' : 'Load Demonstration Dataset'}</span>
            </button>
          ) : null}
          <Link
            to="/rag"
            className="inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-blue-600 hover:bg-blue-500 text-white text-xs font-medium transition-colors whitespace-nowrap"
          >
            <Sparkles className="w-3.5 h-3.5" />
            <span>Ask RAG Assistant</span>
          </Link>
        </div>
      </section>

      {error && (
        <div className="p-4 rounded-xl bg-red-950/40 border border-red-900/70 text-xs text-red-300 flex items-center gap-2">
          <AlertCircle className="w-4 h-4 shrink-0" />
          <span>{error}</span>
        </div>
      )}

      {/* Primary Academic KPIs */}
      <section className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="bg-[#111827] border border-slate-800/90 rounded-xl p-5">
          <div className="flex items-center justify-between text-xs text-slate-400">
            <span>Enrolled Subjects</span>
            <BookOpen className="w-4 h-4 text-blue-400" />
          </div>
          <p className="mt-3 font-display text-2xl font-bold text-slate-50 tabular-nums">
            {kpis?.totalSubjects ?? 0}
          </p>
          <p className="mt-1 text-xs text-slate-500 tabular-nums">
            {kpis?.totalDocuments ?? 0} PDF notes indexed
          </p>
        </div>

        <div className="bg-[#111827] border border-slate-800/90 rounded-xl p-5">
          <div className="flex items-center justify-between text-xs text-slate-400">
            <span>Weekly Study Time</span>
            <CalendarDays className="w-4 h-4 text-violet-400" />
          </div>
          <p className="mt-3 font-display text-2xl font-bold text-slate-50 tabular-nums">
            {kpis?.weeklyStudyHours ?? 0}h
          </p>
          <p className="mt-1 text-xs text-slate-500">Logged over last 7 days</p>
        </div>

        <div className="bg-[#111827] border border-slate-800/90 rounded-xl p-5">
          <div className="flex items-center justify-between text-xs text-slate-400">
            <span>Tasks Completion</span>
            <CheckCircle2 className="w-4 h-4 text-emerald-400" />
          </div>
          <p className="mt-3 font-display text-2xl font-bold text-slate-50 tabular-nums">
            {kpis?.completedTasks ?? 0}{' '}
            <span className="text-sm font-normal text-slate-500">
              / {(kpis?.completedTasks ?? 0) + (kpis?.pendingTasks ?? 0)}
            </span>
          </p>
          <p className="mt-1 text-xs text-slate-500 tabular-nums">
            {kpis?.pendingTasks ?? 0} pending deadlines
          </p>
        </div>

        <div className="bg-[#111827] border border-slate-800/90 rounded-xl p-5">
          <div className="flex items-center justify-between text-xs text-slate-400">
            <span>Quiz Accuracy</span>
            <TrendingUp className="w-4 h-4 text-blue-400" />
          </div>
          <p className="mt-3 font-display text-2xl font-bold text-slate-50 tabular-nums">
            {kpis?.avgQuizScore ?? 0}%
          </p>
          <p className="mt-1 text-xs text-slate-500 tabular-nums">
            Across {kpis?.completedQuizzes ?? 0} completed quizzes
          </p>
        </div>
      </section>

      {/* Module 8: Compact Integrated Overview Strip (Attendance, Gamification, Career, Coding, Exam Prep) */}
      <section className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-4">
        <Link
          to="/attendance"
          className="bg-[#111827] border border-slate-800/90 hover:border-blue-500/40 rounded-xl p-4 transition-colors block"
        >
          <div className="flex items-center justify-between text-xs text-slate-400">
            <span>Attendance</span>
            <CalendarCheck className="w-4 h-4 text-emerald-400" />
          </div>
          <p className="mt-2 font-mono text-xl font-bold text-slate-50 tabular-nums">
            {att?.avgPercentage ?? 100}%
          </p>
          <p className="mt-1 text-[11px] text-slate-400 tabular-nums">
            {att?.totalSubjects ?? 0} tracked · {att?.shortageSubjectsCount ?? 0} shortage
          </p>
        </Link>

        <Link
          to="/achievements"
          className="bg-[#111827] border border-slate-800/90 hover:border-blue-500/40 rounded-xl p-4 transition-colors block"
        >
          <div className="flex items-center justify-between text-xs text-slate-400">
            <span>Points &amp; Streak</span>
            <Flame className="w-4 h-4 text-orange-400" />
          </div>
          <p className="mt-2 font-mono text-xl font-bold text-slate-50 tabular-nums">
            {gam?.totalPoints ?? 0} pts
          </p>
          <p className="mt-1 text-[11px] text-slate-400 tabular-nums">
            {gam?.currentStreak ?? 0}d streak · {gam?.badgesUnlockedCount ?? 0}/
            {gam?.totalBadgesCount ?? 8} badges
          </p>
        </Link>

        <Link
          to="/career"
          className="bg-[#111827] border border-slate-800/90 hover:border-blue-500/40 rounded-xl p-4 transition-colors block"
        >
          <div className="flex items-center justify-between text-xs text-slate-400">
            <span>Career Readiness</span>
            <Briefcase className="w-4 h-4 text-blue-400" />
          </div>
          <p className="mt-2 font-mono text-xl font-bold text-slate-50 tabular-nums">
            {career?.matchScore ?? 0}% match
          </p>
          <p className="mt-1 text-[11px] text-slate-400 truncate">
            {career?.targetRole ?? 'Set career role'} · {career?.skillsCount ?? 0} skills
          </p>
        </Link>

        <Link
          to="/coding"
          className="bg-[#111827] border border-slate-800/90 hover:border-blue-500/40 rounded-xl p-4 transition-colors block"
        >
          <div className="flex items-center justify-between text-xs text-slate-400">
            <span>Coding Practice</span>
            <Code2 className="w-4 h-4 text-violet-400" />
          </div>
          <p className="mt-2 font-mono text-xl font-bold text-slate-50 tabular-nums">
            {coding?.practiceSolved ?? 0}/{coding?.practiceTotal ?? 0} solved
          </p>
          <p className="mt-1 text-[11px] text-slate-400 tabular-nums">
            {coding?.sessionsCount ?? 0} workbench session{coding?.sessionsCount === 1 ? '' : 's'}
          </p>
        </Link>

        <Link
          to="/exam-prep"
          className="bg-[#111827] border border-slate-800/90 hover:border-blue-500/40 rounded-xl p-4 transition-colors block"
        >
          <div className="flex items-center justify-between text-xs text-slate-400">
            <span>Exam Prep Readiness</span>
            <ClipboardCheck className="w-4 h-4 text-amber-400" />
          </div>
          <p className="mt-2 font-mono text-xl font-bold text-slate-50 tabular-nums">
            {examPrep?.avgReadinessScore ?? 0}%
          </p>
          <p className="mt-1 text-[11px] text-slate-400 truncate tabular-nums">
            {examPrep?.nearestExam
              ? `Next: ${examPrep.nearestExam.subjectName}`
              : `${examPrep?.syllabiCount ?? 0} active syllabi`}
          </p>
        </Link>
      </section>

      {/* Charts */}
      <section className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <div className="bg-[#111827] border border-slate-800/90 rounded-xl p-5">
          <div className="flex items-center justify-between mb-4">
            <div>
              <h3 className="font-display text-sm font-semibold text-slate-100">
                Weekly Study Activity
              </h3>
              <p className="text-xs text-slate-400">Hours logged across the last 7 days</p>
            </div>
            <Link to="/analytics" className="text-xs text-blue-400 hover:text-blue-300">
              Full analytics →
            </Link>
          </div>
          <div className="h-60">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={overview?.weeklyStudy ?? []}>
                <CartesianGrid strokeDasharray="3 3" stroke="#1E293B" vertical={false} />
                <XAxis dataKey="day" stroke="#64748B" fontSize={11} tickLine={false} />
                <YAxis stroke="#64748B" fontSize={11} tickLine={false} unit="h" />
                <Tooltip
                  contentStyle={{
                    backgroundColor: '#0D152B',
                    borderColor: '#334155',
                    borderRadius: 8,
                    fontSize: 12,
                  }}
                />
                <Bar dataKey="hours" name="Study Hours" fill="#2563EB" radius={[4, 4, 0, 0]} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </div>

        <div className="bg-[#111827] border border-slate-800/90 rounded-xl p-5">
          <div className="flex items-center justify-between mb-4">
            <div>
              <h3 className="font-display text-sm font-semibold text-slate-100">
                Subject Priority &amp; Mastery
              </h3>
              <p className="text-xs text-slate-400">
                Avg quiz accuracy vs Adaptive Priority Score
              </p>
            </div>
            <Link to="/adaptive" className="text-xs text-blue-400 hover:text-blue-300">
              Adaptive details →
            </Link>
          </div>
          <div className="h-60">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={overview?.subjectPerformance ?? []}>
                <CartesianGrid strokeDasharray="3 3" stroke="#1E293B" vertical={false} />
                <XAxis dataKey="subject" stroke="#64748B" fontSize={11} tickLine={false} />
                <YAxis stroke="#64748B" fontSize={11} tickLine={false} domain={[0, 100]} />
                <Tooltip
                  contentStyle={{
                    backgroundColor: '#0D152B',
                    borderColor: '#334155',
                    borderRadius: 8,
                    fontSize: 12,
                  }}
                />
                <Bar dataKey="avgQuizScore" name="Quiz Avg %" fill="#2563EB" radius={[4, 4, 0, 0]} />
                <Bar
                  dataKey="priorityScore"
                  name="Priority Score"
                  fill="#7C3AED"
                  radius={[4, 4, 0, 0]}
                />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </div>
      </section>

      {/* Bottom 3-column operational panels */}
      <section className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        {/* Adaptive Recommendations */}
        <div className="bg-[#111827] border border-slate-800/90 rounded-xl p-5 flex flex-col">
          <div className="flex items-center justify-between mb-4">
            <div className="flex items-center gap-2">
              <BrainCircuit className="w-4 h-4 text-violet-400" />
              <h3 className="font-display text-sm font-semibold text-slate-100">
                AI Recommendations &amp; Focus
              </h3>
            </div>
            <Link to="/adaptive" className="text-xs text-blue-400 hover:text-blue-300">
              View formula
            </Link>
          </div>
          <div className="divide-y divide-slate-800/80 flex-1">
            {(overview?.adaptive.subjectRankings ?? []).slice(0, 4).map((item) => (
              <div key={item.subjectId} className="py-3 first:pt-0 last:pb-0">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-medium text-slate-100 truncate">
                    #{item.priorityRank} {item.subjectName}
                  </span>
                  <span
                    className={`text-[11px] font-medium px-2 py-0.5 rounded ${
                      item.tier === 'Critical Focus'
                        ? 'bg-rose-500/15 text-rose-300'
                        : item.tier === 'Needs Practice'
                        ? 'bg-amber-500/15 text-amber-300'
                        : 'bg-emerald-500/15 text-emerald-300'
                    }`}
                  >
                    {item.tier}
                  </span>
                </div>
                <p className="mt-1 text-[11px] text-slate-400 tabular-nums">
                  Priority {item.priorityScore} · Quiz Avg {item.avgQuizScore}% ·{' '}
                  {item.pendingTasks} pending tasks
                </p>
              </div>
            ))}
          </div>
        </div>

        {/* Pending Tasks & Exams */}
        <div className="bg-[#111827] border border-slate-800/90 rounded-xl p-5 flex flex-col">
          <div className="flex items-center justify-between mb-4">
            <h3 className="font-display text-sm font-semibold text-slate-100">
              Upcoming Deadlines &amp; Exams
            </h3>
            <Link to="/tasks" className="text-xs text-blue-400 hover:text-blue-300">
              All tasks
            </Link>
          </div>
          <div className="space-y-3 flex-1">
            {upcomingTasks.length === 0 ? (
              <p className="text-xs text-slate-500">No pending assignments or tasks.</p>
            ) : (
              upcomingTasks.map((t) => (
                <div
                  key={t.id}
                  className="flex items-start justify-between gap-3 pb-2.5 border-b border-slate-800/70 last:border-none last:pb-0"
                >
                  <div className="min-w-0">
                    <p className="text-xs font-medium text-slate-200 truncate">{t.title}</p>
                    <p className="text-[11px] text-slate-500 mt-0.5">{t.subjectName}</p>
                  </div>
                  <span className="text-[11px] font-mono tabular-nums text-amber-300 shrink-0">
                    {t.dueDate}
                  </span>
                </div>
              ))
            )}

            {upcomingExams.length > 0 && (
              <div className="pt-3 border-t border-slate-800">
                <p className="text-[11px] font-medium uppercase tracking-wider text-slate-500 mb-2">
                  Exam Schedule
                </p>
                <div className="space-y-1.5">
                  {upcomingExams.map((ex) => (
                    <div key={ex.id} className="flex items-center justify-between text-xs">
                      <span className="text-slate-300 truncate">
                        {ex.code} · {ex.name}
                      </span>
                      <span className="font-mono tabular-nums text-blue-400 shrink-0 ml-2">
                        {ex.examDate}
                      </span>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </div>
        </div>

        {/* Recent Automation Activity & Notices */}
        <div className="bg-[#111827] border border-slate-800/90 rounded-xl p-5 flex flex-col">
          <div className="flex items-center justify-between mb-4">
            <div className="flex items-center gap-2">
              <Workflow className="w-4 h-4 text-blue-400" />
              <h3 className="font-display text-sm font-semibold text-slate-100">
                Automation &amp; Notices
              </h3>
            </div>
            <Link
              to="/automation"
              className="text-xs text-blue-400 hover:text-blue-300 inline-flex items-center gap-1"
            >
              <span>Automation</span>
              <ArrowRight className="w-3 h-3" />
            </Link>
          </div>

          <div className="space-y-3 flex-1">
            {recentRuns.length > 0 && (
              <div className="space-y-2">
                <p className="text-[11px] font-medium uppercase tracking-wider text-slate-500">
                  Recent Automation Runs
                </p>
                {recentRuns.slice(0, 3).map((run) => (
                  <div
                    key={run.id}
                    className="flex items-start justify-between gap-2 text-xs pb-2 border-b border-slate-800/70 last:border-none last:pb-0"
                  >
                    <div className="min-w-0">
                      <p className="font-medium text-slate-200 truncate">{run.ruleName}</p>
                      <p className="text-[11px] text-slate-400 line-clamp-1">
                        {run.errorMessage || run.outputSummary}
                      </p>
                    </div>
                    <span
                      className={`text-[11px] font-mono shrink-0 ${
                        run.status === 'completed' ? 'text-emerald-400' : 'text-amber-400'
                      }`}
                    >
                      {run.status}
                    </span>
                  </div>
                ))}
              </div>
            )}

            {announcements.slice(0, 1).map((a) => (
              <div key={a.id} className="p-3 rounded-lg bg-[#0A0F1E] border border-slate-800/80">
                <div className="flex items-center gap-1.5 text-[11px] text-blue-400 mb-0.5">
                  <Megaphone className="w-3 h-3" />
                  <span>Campus Notice</span>
                </div>
                <p className="text-xs font-medium text-slate-100">{a.title}</p>
                <p className="mt-1 text-[11px] text-slate-400 line-clamp-2">{a.body}</p>
              </div>
            ))}

            <div className="pt-1 space-y-1.5">
              <p className="text-[11px] font-medium uppercase tracking-wider text-slate-500">
                Recent Logs
              </p>
              {(overview?.recentActivities ?? []).slice(0, 3).map((act) => (
                <div key={act.id} className="flex items-start gap-2 text-xs">
                  <FileText className="w-3.5 h-3.5 text-slate-500 mt-0.5 shrink-0" />
                  <span className="text-slate-300 line-clamp-1">{act.summary}</span>
                </div>
              ))}
              {(overview?.recentActivities ?? []).length === 0 && (
                <p className="text-xs text-slate-500">No recent learning activity logged.</p>
              )}
            </div>
          </div>
        </div>
      </section>
    </div>
  );
}
