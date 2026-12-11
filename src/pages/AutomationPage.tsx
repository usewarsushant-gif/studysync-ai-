import React, { useCallback, useEffect, useState } from 'react';
import {
  Activity,
  ArrowRight,
  BrainCircuit,
  CalendarClock,
  CheckCircle2,
  Clock,
  FileBarChart2,
  Loader2,
  Play,
  Plus,
  RefreshCw,
  Settings2,
  ShieldCheck,
  Sparkles,
  Trash2,
  Workflow,
  XCircle,
} from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { apiClient } from '../services/apiClient';
import type {
  AdminAutomationRunItem,
  AutomationDashboardData,
  AutomationPreferencesItem,
  RevisionQueueItem,
} from '../types';

type TabKey = 'dashboard' | 'workflows' | 'revisions' | 'reports';

const TRIGGER_LABELS: Record<string, string> = {
  quiz_submitted: 'Quiz Submitted',
  deadline_approaching: 'Assignment Deadline Approaching',
  weekly_schedule: 'Weekly Schedule',
  pdf_uploaded: 'New PDF Uploaded',
  schedule_change: 'Exam or Availability Changed',
  low_score_streak: 'Weak Topic Streak',
  attendance_shortage: 'Attendance Below Target',
  milestone_reached: 'Learning Milestone Reached',
};

const CONDITION_LABELS: Record<string, string> = {
  score_below: 'Score Below Threshold (%)',
  attendance_below: 'Attendance Below Threshold (%)',
  task_incomplete: 'Task is Incomplete',
  weekly_data_ready: 'Weekly Learning Data Ready',
  pdf_processed: 'PDF Embedded & Indexed',
  exam_changed: 'Exam Date / Hours Changed',
  always: 'Always Execute',
};

const ACTION_LABELS: Record<string, string> = {
  adaptive_revision_and_notify: 'Queue Adaptive Revision & Notify',
  send_deadline_reminder: 'Send Smart Deadline Reminders',
  generate_weekly_report: 'Generate Weekly AI Report',
  summarize_and_index_pdf: 'Summarize PDF & Notify RAG',
  recalculate_study_schedule: 'Recalculate Adaptive Study Plan',
  generate_practice_quiz: 'Auto-Generate Practice Quiz',
  send_attendance_alert: 'Send Attendance Shortage Alert',
  award_milestone_bonus: 'Evaluate & Award Milestone Badges',
};

export function AutomationPage() {
  const { dbUser } = useAuth();
  const [tab, setTab] = useState<TabKey>('dashboard');
  const [data, setData] = useState<AutomationDashboardData | null>(null);
  const [adminRuns, setAdminRuns] = useState<AdminAutomationRunItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [busyAction, setBusyAction] = useState<string | null>(null);
  const [banner, setBanner] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);

  // Workflow builder form state
  const [ruleName, setRuleName] = useState('');
  const [ruleDesc, setRuleDesc] = useState('');
  const [triggerType, setTriggerType] = useState('quiz_submitted');
  const [conditionField, setConditionField] = useState('score_below');
  const [conditionOperator, setConditionOperator] = useState<'lt' | 'lte' | 'eq'>('lt');
  const [conditionValue, setConditionValue] = useState('50');
  const [actionType, setActionType] = useState('adaptive_revision_and_notify');
  const [scheduleCron, setScheduleCron] = useState('event');

  // Preferences draft state
  const [prefsDraft, setPrefsDraft] = useState<AutomationPreferencesItem | null>(null);

  const isPrivileged = dbUser?.roleName === 'faculty' || dbUser?.roleName === 'admin';

  const loadDashboard = useCallback(async () => {
    setLoading(true);
    try {
      const res = await apiClient.getAutomationDashboard();
      setData(res);
      setPrefsDraft(res.preferences);
      if (isPrivileged) {
        try {
          const audit = await apiClient.getAdminAutomationRuns();
          setAdminRuns(audit.runs);
        } catch {
          // ignore if non-privileged
        }
      }
    } catch (err) {
      setBanner({
        type: 'err',
        text: err instanceof Error ? err.message : 'Failed to load automation dashboard.',
      });
    } finally {
      setLoading(false);
    }
  }, [isPrivileged]);

  useEffect(() => {
    void loadDashboard();
  }, [loadDashboard]);

  const handleRunCycle = async () => {
    setBusyAction('cycle');
    setBanner(null);
    try {
      const res = await apiClient.runAutomationCycle();
      setBanner({
        type: 'ok',
        text: `Scheduled cycle executed: ${res.completed} completed, ${res.skipped} deduplicated, ${res.failed} failed.`,
      });
      await loadDashboard();
    } catch (err) {
      setBanner({
        type: 'err',
        text: err instanceof Error ? err.message : 'Failed to run automation cycle.',
      });
    } finally {
      setBusyAction(null);
    }
  };

  const handleRecalculateSchedule = async () => {
    setBusyAction('schedule');
    setBanner(null);
    try {
      const res = await apiClient.recalculateStudySchedule();
      setBanner({
        type: 'ok',
        text: `Adaptive schedule "${res.title}" generated with ${res.sessionCount} prioritized sessions (saved to Study Planner).`,
      });
      await loadDashboard();
    } catch (err) {
      setBanner({
        type: 'err',
        text: err instanceof Error ? err.message : 'Failed to recalculate study schedule.',
      });
    } finally {
      setBusyAction(null);
    }
  };

  const handleGenerateWeakQuiz = async () => {
    setBusyAction('quiz');
    setBanner(null);
    try {
      const res = await apiClient.generateWeakTopicQuiz();
      setBanner({
        type: 'ok',
        text: `Generated ${res.questionCount}-question practice quiz "${res.topic}" for ${res.subjectName} (open Smart Quizzes to attempt).`,
      });
      await loadDashboard();
    } catch (err) {
      setBanner({
        type: 'err',
        text: err instanceof Error ? err.message : 'Failed to generate practice quiz.',
      });
    } finally {
      setBusyAction(null);
    }
  };

  const handleGenerateReport = async () => {
    setBusyAction('report');
    setBanner(null);
    try {
      const res = await apiClient.generateWeeklyReport();
      setBanner({
        type: 'ok',
        text: `Weekly Performance Report (${res.report.weekStartDate} to ${res.report.weekEndDate}) saved to PostgreSQL.`,
      });
      await loadDashboard();
    } catch (err) {
      setBanner({
        type: 'err',
        text: err instanceof Error ? err.message : 'Failed to generate weekly report.',
      });
    } finally {
      setBusyAction(null);
    }
  };

  const handleToggleRule = async (ruleId: number, currentEnabled: boolean) => {
    setBusyAction(`toggle-${ruleId}`);
    try {
      await apiClient.updateAutomationRule(ruleId, { enabled: !currentEnabled });
      await loadDashboard();
    } catch (err) {
      setBanner({
        type: 'err',
        text: err instanceof Error ? err.message : 'Failed to toggle rule.',
      });
    } finally {
      setBusyAction(null);
    }
  };

  const handleExecuteRule = async (ruleId: number) => {
    setBusyAction(`exec-${ruleId}`);
    setBanner(null);
    try {
      const { result } = await apiClient.executeAutomationRule(ruleId);
      setBanner({
        type: 'ok',
        text: `Workflow executed (${result.completed} completed, ${result.failed} failed). See Execution History below.`,
      });
      await loadDashboard();
    } catch (err) {
      setBanner({
        type: 'err',
        text: err instanceof Error ? err.message : 'Workflow execution failed.',
      });
    } finally {
      setBusyAction(null);
    }
  };

  const handleDeleteRule = async (ruleId: number) => {
    setBusyAction(`del-${ruleId}`);
    try {
      await apiClient.deleteAutomationRule(ruleId);
      await loadDashboard();
    } catch (err) {
      setBanner({
        type: 'err',
        text: err instanceof Error ? err.message : 'Failed to delete workflow rule.',
      });
    } finally {
      setBusyAction(null);
    }
  };

  const handleCreateRule = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!ruleName.trim()) return;
    setBusyAction('create-rule');
    setBanner(null);
    try {
      await apiClient.createAutomationRule({
        name: ruleName.trim(),
        description: ruleDesc.trim(),
        triggerType,
        conditionField,
        conditionOperator,
        conditionValue: conditionValue.trim() || 'true',
        actionType,
        scheduleCron,
        enabled: true,
      });
      setRuleName('');
      setRuleDesc('');
      setBanner({ type: 'ok', text: 'New Trigger → Condition → Action workflow saved.' });
      await loadDashboard();
    } catch (err) {
      setBanner({
        type: 'err',
        text: err instanceof Error ? err.message : 'Failed to create workflow rule.',
      });
    } finally {
      setBusyAction(null);
    }
  };

  const handleUpdateRevisionStatus = async (
    id: number,
    status: RevisionQueueItem['status']
  ) => {
    setBusyAction(`rev-${id}`);
    try {
      await apiClient.updateRevisionStatus(id, status);
      await loadDashboard();
    } catch (err) {
      setBanner({
        type: 'err',
        text: err instanceof Error ? err.message : 'Failed to update revision status.',
      });
    } finally {
      setBusyAction(null);
    }
  };

  const handleSavePreferences = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!prefsDraft) return;
    setBusyAction('prefs');
    setBanner(null);
    try {
      const res = await apiClient.updateAutomationPreferences({
        autoScheduleEnabled: prefsDraft.autoScheduleEnabled,
        autoQuizEnabled: prefsDraft.autoQuizEnabled,
        weeklyReportEnabled: prefsDraft.weeklyReportEnabled,
        autoPdfIntelligence: prefsDraft.autoPdfIntelligence,
        weakTopicThreshold: Number(prefsDraft.weakTopicThreshold),
        quizFrequencyDays: Number(prefsDraft.quizFrequencyDays),
        customReminderDays: Number(prefsDraft.customReminderDays),
        deadlineReminderDaysJson: prefsDraft.deadlineReminderDaysJson,
        attendanceThreshold: Number(prefsDraft.attendanceThreshold ?? 75),
      });
      setPrefsDraft(res.preferences);
      setBanner({ type: 'ok', text: 'Automation preferences updated in PostgreSQL.' });
      await loadDashboard();
    } catch (err) {
      setBanner({
        type: 'err',
        text: err instanceof Error ? err.message : 'Failed to save preferences.',
      });
    } finally {
      setBusyAction(null);
    }
  };

  if (loading && !data) {
    return (
      <div className="flex items-center justify-center py-20 text-slate-400 gap-2 text-sm">
        <Loader2 className="w-4 h-4 animate-spin text-blue-400" />
        <span>Loading Intelligent Automation Engine...</span>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      {/* Header & Quick Triggers */}
      <div className="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-4">
        <div>
          <h2 className="font-display text-xl font-semibold text-slate-100">
            Intelligent Automation Engine
          </h2>
          <p className="text-sm text-slate-400 mt-1">
            Event-driven workflows, adaptive revision escalation, smart deadline reminders, auto-quizzes, and weekly Gemini reports.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            disabled={busyAction !== null}
            onClick={() => void handleRunCycle()}
            className="inline-flex items-center gap-2 px-3.5 py-2 rounded-lg bg-blue-600 hover:bg-blue-500 disabled:opacity-50 text-xs font-medium text-white transition-colors"
          >
            {busyAction === 'cycle' ? (
              <Loader2 className="w-3.5 h-3.5 animate-spin" />
            ) : (
              <Play className="w-3.5 h-3.5" />
            )}
            <span>Run Automation Cycle</span>
          </button>
          <button
            type="button"
            disabled={busyAction !== null}
            onClick={() => void handleRecalculateSchedule()}
            className="inline-flex items-center gap-2 px-3 py-2 rounded-lg bg-[#111827] hover:bg-slate-800 border border-slate-700 disabled:opacity-50 text-xs font-medium text-slate-200 transition-colors"
          >
            {busyAction === 'schedule' ? (
              <Loader2 className="w-3.5 h-3.5 animate-spin text-blue-400" />
            ) : (
              <CalendarClock className="w-3.5 h-3.5 text-blue-400" />
            )}
            <span>Recalculate Schedule</span>
          </button>
          <button
            type="button"
            disabled={busyAction !== null}
            onClick={() => void handleGenerateWeakQuiz()}
            className="inline-flex items-center gap-2 px-3 py-2 rounded-lg bg-[#111827] hover:bg-slate-800 border border-slate-700 disabled:opacity-50 text-xs font-medium text-slate-200 transition-colors"
          >
            {busyAction === 'quiz' ? (
              <Loader2 className="w-3.5 h-3.5 animate-spin text-violet-400" />
            ) : (
              <Sparkles className="w-3.5 h-3.5 text-violet-400" />
            )}
            <span>Auto-Quiz Weak Topic</span>
          </button>
        </div>
      </div>

      {banner && (
        <div
          className={`px-4 py-3 rounded-lg border text-xs flex items-center justify-between gap-3 ${
            banner.type === 'ok'
              ? 'bg-emerald-950/30 border-emerald-800/60 text-emerald-300'
              : 'bg-rose-950/30 border-rose-800/60 text-rose-300'
          }`}
        >
          <span>{banner.text}</span>
          <button
            type="button"
            onClick={() => setBanner(null)}
            className="text-slate-400 hover:text-slate-200"
          >
            Dismiss
          </button>
        </div>
      )}

      {/* KPI Strip */}
      {data && (
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
          <div className="bg-[#111827] border border-slate-800 rounded-xl p-4">
            <div className="flex items-center justify-between text-xs text-slate-400">
              <span>Active Rules</span>
              <Workflow className="w-4 h-4 text-blue-400" />
            </div>
            <p className="mt-2 font-mono text-2xl font-semibold text-slate-100 tabular-nums">
              {data.stats.activeRules}
              <span className="text-sm text-slate-500 font-normal">
                {' '}
                / {data.stats.totalRules}
              </span>
            </p>
          </div>

          <div className="bg-[#111827] border border-slate-800 rounded-xl p-4">
            <div className="flex items-center justify-between text-xs text-slate-400">
              <span>Completed Runs</span>
              <CheckCircle2 className="w-4 h-4 text-emerald-400" />
            </div>
            <p className="mt-2 font-mono text-2xl font-semibold text-slate-100 tabular-nums">
              {data.stats.completedRuns}
            </p>
          </div>

          <div className="bg-[#111827] border border-slate-800 rounded-xl p-4">
            <div className="flex items-center justify-between text-xs text-slate-400">
              <span>Failed Runs</span>
              <XCircle className="w-4 h-4 text-rose-400" />
            </div>
            <p className="mt-2 font-mono text-2xl font-semibold text-slate-100 tabular-nums">
              {data.stats.failedRuns}
            </p>
          </div>

          <div className="bg-[#111827] border border-slate-800 rounded-xl p-4">
            <div className="flex items-center justify-between text-xs text-slate-400">
              <span>Revision Queue</span>
              <BrainCircuit className="w-4 h-4 text-violet-400" />
            </div>
            <p className="mt-2 font-mono text-2xl font-semibold text-slate-100 tabular-nums">
              {data.stats.pendingRevisions}
            </p>
          </div>
        </div>
      )}

      {/* Navigation Tabs */}
      <div className="flex flex-wrap gap-2 border-b border-slate-800 pb-2">
        {(
          [
            { key: 'dashboard', label: 'Execution Dashboard', icon: Activity },
            { key: 'workflows', label: 'Visual Workflow Builder', icon: Workflow },
            { key: 'revisions', label: 'Adaptive Revision Queue', icon: BrainCircuit },
            { key: 'reports', label: 'Weekly Reports & Preferences', icon: FileBarChart2 },
          ] as const
        ).map((item) => {
          const Icon = item.icon;
          const active = tab === item.key;
          return (
            <button
              key={item.key}
              type="button"
              onClick={() => setTab(item.key)}
              className={`inline-flex items-center gap-2 px-3.5 py-2 rounded-lg text-xs font-medium transition-colors ${
                active
                  ? 'bg-blue-600/15 text-blue-400 border border-blue-500/30'
                  : 'text-slate-400 hover:text-slate-200 hover:bg-slate-800/50 border border-transparent'
              }`}
            >
              <Icon className="w-3.5 h-3.5" />
              <span>{item.label}</span>
            </button>
          );
        })}
      </div>

      {/* TAB 1: DASHBOARD & EXECUTION HISTORY */}
      {tab === 'dashboard' && data && (
        <div className="space-y-6">
          <div className="bg-[#111827] border border-slate-800 rounded-xl p-5">
            <div className="flex items-center justify-between mb-4">
              <h3 className="text-sm font-semibold text-slate-100 flex items-center gap-2">
                <Clock className="w-4 h-4 text-blue-400" />
                <span>Upcoming & Event-Driven Automation Triggers</span>
              </h3>
              <button
                type="button"
                onClick={() => void loadDashboard()}
                className="inline-flex items-center gap-1.5 text-xs text-slate-400 hover:text-slate-200"
              >
                <RefreshCw className="w-3.5 h-3.5" />
                <span>Refresh</span>
              </button>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead>
                  <tr className="border-b border-slate-800 text-slate-400">
                    <th className="py-2 pr-4 font-medium">Workflow Rule</th>
                    <th className="py-2 pr-4 font-medium">Mode</th>
                    <th className="py-2 pr-4 font-medium">Next Scheduled Check</th>
                    <th className="py-2 pr-4 font-medium">Last Executed</th>
                    <th className="py-2 font-medium text-right">Action</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-800/60">
                  {data.upcomingActions.map((item) => (
                    <tr key={item.ruleId} className="text-slate-300">
                      <td className="py-2.5 pr-4 font-medium text-slate-100">{item.ruleName}</td>
                      <td className="py-2.5 pr-4 text-slate-400">{item.mode}</td>
                      <td className="py-2.5 pr-4 font-mono tabular-nums text-slate-400">
                        {item.nextRunAt
                          ? new Date(item.nextRunAt).toLocaleString()
                          : 'On Event Trigger'}
                      </td>
                      <td className="py-2.5 pr-4 font-mono tabular-nums text-slate-400">
                        {item.lastRunAt ? new Date(item.lastRunAt).toLocaleString() : 'Not yet run'}
                      </td>
                      <td className="py-2.5 text-right">
                        <button
                          type="button"
                          disabled={busyAction !== null}
                          onClick={() => void handleExecuteRule(item.ruleId)}
                          className="inline-flex items-center gap-1 px-2.5 py-1 rounded bg-slate-800 hover:bg-slate-700 text-blue-400 disabled:opacity-50"
                        >
                          {busyAction === `exec-${item.ruleId}` ? (
                            <Loader2 className="w-3 h-3 animate-spin" />
                          ) : (
                            <Play className="w-3 h-3" />
                          )}
                          <span>Run Now</span>
                        </button>
                      </td>
                    </tr>
                  ))}
                  {data.upcomingActions.length === 0 && (
                    <tr>
                      <td colSpan={5} className="py-6 text-center text-slate-500">
                        No active rules. Enable a rule in Visual Workflow Builder.
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
          </div>

          <div className="bg-[#111827] border border-slate-800 rounded-xl p-5">
            <h3 className="text-sm font-semibold text-slate-100 mb-4">
              Recent Automation Execution History
            </h3>
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead>
                  <tr className="border-b border-slate-800 text-slate-400">
                    <th className="py-2 pr-4 font-medium">Status</th>
                    <th className="py-2 pr-4 font-medium">Rule</th>
                    <th className="py-2 pr-4 font-medium">Attempts</th>
                    <th className="py-2 pr-4 font-medium">Duration</th>
                    <th className="py-2 pr-4 font-medium">Output / Diagnostics</th>
                    <th className="py-2 font-medium">Executed At</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-800/60">
                  {data.runs.map((run) => (
                    <tr key={run.id} className="text-slate-300 align-top">
                      <td className="py-2.5 pr-4 whitespace-nowrap">
                        <span
                          className={`inline-flex items-center gap-1 font-medium ${
                            run.status === 'completed'
                              ? 'text-emerald-400'
                              : run.status === 'failed'
                              ? 'text-rose-400'
                              : 'text-amber-400'
                          }`}
                        >
                          {run.status === 'completed' ? (
                            <CheckCircle2 className="w-3.5 h-3.5" />
                          ) : (
                            <XCircle className="w-3.5 h-3.5" />
                          )}
                          <span>{run.status}</span>
                        </span>
                      </td>
                      <td className="py-2.5 pr-4 font-medium text-slate-100">{run.ruleName}</td>
                      <td className="py-2.5 pr-4 font-mono tabular-nums">{run.attemptCount}</td>
                      <td className="py-2.5 pr-4 font-mono tabular-nums text-slate-400">
                        {run.durationMs}ms
                      </td>
                      <td className="py-2.5 pr-4 max-w-md text-slate-300">
                        {run.status === 'failed' ? (
                          <span className="text-rose-300">{run.errorMessage}</span>
                        ) : (
                          <span>{run.outputSummary}</span>
                        )}
                      </td>
                      <td className="py-2.5 font-mono tabular-nums text-slate-400 whitespace-nowrap">
                        {new Date(run.executedAt).toLocaleString()}
                      </td>
                    </tr>
                  ))}
                  {data.runs.length === 0 && (
                    <tr>
                      <td colSpan={6} className="py-8 text-center text-slate-500">
                        No automation runs recorded yet. Click “Run Automation Cycle” or trigger any rule to verify live execution.
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
          </div>

          {isPrivileged && (
            <div className="bg-[#111827] border border-slate-800 rounded-xl p-5">
              <h3 className="text-sm font-semibold text-slate-100 mb-4 flex items-center gap-2">
                <ShieldCheck className="w-4 h-4 text-violet-400" />
                <span>Platform Automation Audit Log (Faculty / Admin RBAC)</span>
              </h3>
              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead>
                    <tr className="border-b border-slate-800 text-slate-400">
                      <th className="py-2 pr-4 font-medium">User</th>
                      <th className="py-2 pr-4 font-medium">Rule</th>
                      <th className="py-2 pr-4 font-medium">Status</th>
                      <th className="py-2 pr-4 font-medium">Summary</th>
                      <th className="py-2 font-medium">Timestamp</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-800/60">
                    {adminRuns.map((r) => (
                      <tr key={r.id} className="text-slate-300">
                        <td className="py-2 pr-4">{r.userName}</td>
                        <td className="py-2 pr-4 font-medium text-slate-100">{r.ruleName}</td>
                        <td className="py-2 pr-4 capitalize">{r.status}</td>
                        <td className="py-2 pr-4 max-w-sm truncate">
                          {r.errorMessage || r.outputSummary}
                        </td>
                        <td className="py-2 font-mono tabular-nums text-slate-400 whitespace-nowrap">
                          {new Date(r.executedAt).toLocaleString()}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}
        </div>
      )}

      {/* TAB 2: VISUAL WORKFLOW BUILDER */}
      {tab === 'workflows' && data && (
        <div className="space-y-6">
          <form
            onSubmit={handleCreateRule}
            className="bg-[#111827] border border-slate-800 rounded-xl p-5 space-y-4"
          >
            <h3 className="text-sm font-semibold text-slate-100 flex items-center gap-2">
              <Plus className="w-4 h-4 text-blue-400" />
              <span>Create Workflow Rule (Trigger → Condition → Action)</span>
            </h3>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              <div>
                <label className="block text-xs text-slate-400 mb-1">Rule Name</label>
                <input
                  type="text"
                  required
                  value={ruleName}
                  onChange={(e) => setRuleName(e.target.value)}
                  placeholder="e.g., Auto-Revise OS Below 55%"
                  className="w-full px-3 py-2 rounded-lg bg-[#0A0F1E] border border-slate-800 text-sm text-slate-100 focus:outline-none focus:border-blue-500"
                />
              </div>
              <div>
                <label className="block text-xs text-slate-400 mb-1">Schedule / Trigger Mode</label>
                <select
                  value={scheduleCron}
                  onChange={(e) => setScheduleCron(e.target.value)}
                  className="w-full px-3 py-2 rounded-lg bg-[#0A0F1E] border border-slate-800 text-sm text-slate-100 focus:outline-none focus:border-blue-500"
                >
                  <option value="event">Real-Time Event Trigger</option>
                  <option value="0 */6 * * *">Every 6 Hours (Cron)</option>
                  <option value="0 9 */3 * *">Every 3 Days (Cron)</option>
                  <option value="0 8 * * 1">Weekly Schedule (Monday 08:00)</option>
                </select>
              </div>
            </div>

            {/* 3-Node Visual Flow Builder */}
            <div className="grid grid-cols-1 lg:grid-cols-[1fr_auto_1fr_auto_1fr] items-center gap-3 pt-1">
              <div className="bg-[#0A0F1E] border border-blue-500/30 rounded-lg p-3 space-y-2">
                <p className="text-[11px] font-semibold uppercase tracking-wider text-blue-400">
                  1. Trigger
                </p>
                <select
                  value={triggerType}
                  onChange={(e) => setTriggerType(e.target.value)}
                  className="w-full px-2.5 py-2 rounded bg-[#111827] border border-slate-700 text-xs text-slate-100"
                >
                  {Object.entries(TRIGGER_LABELS).map(([k, v]) => (
                    <option key={k} value={k}>
                      {v}
                    </option>
                  ))}
                </select>
              </div>

              <ArrowRight className="w-4 h-4 text-slate-500 hidden lg:block mx-auto" />

              <div className="bg-[#0A0F1E] border border-violet-500/30 rounded-lg p-3 space-y-2">
                <p className="text-[11px] font-semibold uppercase tracking-wider text-violet-400">
                  2. Condition
                </p>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                  <select
                    value={conditionField}
                    onChange={(e) => setConditionField(e.target.value)}
                    className="w-full px-2 py-2 rounded bg-[#111827] border border-slate-700 text-xs text-slate-100"
                  >
                    {Object.entries(CONDITION_LABELS).map(([k, v]) => (
                      <option key={k} value={k}>
                        {v}
                      </option>
                    ))}
                  </select>
                  <div className="flex gap-1.5">
                    <select
                      value={conditionOperator}
                      onChange={(e) =>
                        setConditionOperator(e.target.value as 'lt' | 'lte' | 'eq')
                      }
                      className="px-2 py-2 rounded bg-[#111827] border border-slate-700 text-xs text-slate-100"
                    >
                      <option value="lt">&lt;</option>
                      <option value="lte">&le;</option>
                      <option value="eq">=</option>
                    </select>
                    <input
                      type="text"
                      value={conditionValue}
                      onChange={(e) => setConditionValue(e.target.value)}
                      className="w-full px-2 py-2 rounded bg-[#111827] border border-slate-700 text-xs text-slate-100 font-mono"
                    />
                  </div>
                </div>
              </div>

              <ArrowRight className="w-4 h-4 text-slate-500 hidden lg:block mx-auto" />

              <div className="bg-[#0A0F1E] border border-emerald-500/30 rounded-lg p-3 space-y-2">
                <p className="text-[11px] font-semibold uppercase tracking-wider text-emerald-400">
                  3. Action
                </p>
                <select
                  value={actionType}
                  onChange={(e) => setActionType(e.target.value)}
                  className="w-full px-2.5 py-2 rounded bg-[#111827] border border-slate-700 text-xs text-slate-100"
                >
                  {Object.entries(ACTION_LABELS).map(([k, v]) => (
                    <option key={k} value={k}>
                      {v}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            <div className="flex flex-col sm:flex-row sm:items-center gap-3 justify-between pt-2">
              <input
                type="text"
                value={ruleDesc}
                onChange={(e) => setRuleDesc(e.target.value)}
                placeholder="Optional description of workflow behavior..."
                className="flex-1 px-3 py-2 rounded-lg bg-[#0A0F1E] border border-slate-800 text-xs text-slate-200 focus:outline-none focus:border-blue-500"
              />
              <button
                type="submit"
                disabled={busyAction !== null}
                className="inline-flex items-center justify-center gap-2 px-4 py-2 rounded-lg bg-blue-600 hover:bg-blue-500 disabled:opacity-50 text-xs font-medium text-white"
              >
                {busyAction === 'create-rule' ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                ) : (
                  <Plus className="w-3.5 h-3.5" />
                )}
                <span>Add Workflow Rule</span>
              </button>
            </div>
          </form>

          {/* Existing Workflow Pipeline Cards */}
          <div className="space-y-3">
            {data.rules.map((rule) => (
              <div
                key={rule.id}
                className="bg-[#111827] border border-slate-800 rounded-xl p-4 space-y-3"
              >
                <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
                  <div>
                    <div className="flex items-center gap-2.5">
                      <h4 className="text-sm font-semibold text-slate-100">{rule.name}</h4>
                      <span className="text-[11px] font-mono text-slate-400 tabular-nums">
                        {rule.runCount} run{rule.runCount === 1 ? '' : 's'}
                      </span>
                    </div>
                    {rule.description && (
                      <p className="text-xs text-slate-400 mt-1">{rule.description}</p>
                    )}
                  </div>
                  <div className="flex items-center gap-2 shrink-0">
                    <button
                      type="button"
                      disabled={busyAction !== null}
                      onClick={() => void handleExecuteRule(rule.id)}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-xs font-medium text-blue-400"
                    >
                      {busyAction === `exec-${rule.id}` ? (
                        <Loader2 className="w-3.5 h-3.5 animate-spin" />
                      ) : (
                        <Play className="w-3.5 h-3.5" />
                      )}
                      <span>Execute</span>
                    </button>
                    <button
                      type="button"
                      disabled={busyAction !== null}
                      onClick={() => void handleToggleRule(rule.id, rule.enabled)}
                      className={`px-3 py-1.5 rounded-lg text-xs font-medium border transition-colors ${
                        rule.enabled
                          ? 'bg-emerald-950/30 border-emerald-700/60 text-emerald-300'
                          : 'bg-slate-900 border-slate-700 text-slate-400'
                      }`}
                    >
                      {rule.enabled ? 'Enabled' : 'Disabled'}
                    </button>
                    <button
                      type="button"
                      disabled={busyAction !== null}
                      onClick={() => void handleDeleteRule(rule.id)}
                      aria-label={`Delete rule ${rule.name}`}
                      className="p-1.5 rounded-lg text-slate-500 hover:text-rose-400 hover:bg-slate-800"
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  </div>
                </div>

                {/* Visual 3-Stage Pipeline Strip */}
                <div className="grid grid-cols-1 md:grid-cols-[1fr_auto_1fr_auto_1fr] items-center gap-2 pt-1 text-xs">
                  <div className="px-3 py-2 rounded-lg bg-[#0A0F1E] border border-slate-800">
                    <span className="text-[10px] uppercase tracking-wider text-blue-400 block">
                      Trigger
                    </span>
                    <span className="text-slate-200 font-medium">
                      {TRIGGER_LABELS[rule.triggerType] ?? rule.triggerType}
                    </span>
                  </div>
                  <ArrowRight className="w-3.5 h-3.5 text-slate-600 hidden md:block" />
                  <div className="px-3 py-2 rounded-lg bg-[#0A0F1E] border border-slate-800">
                    <span className="text-[10px] uppercase tracking-wider text-violet-400 block">
                      Condition
                    </span>
                    <span className="text-slate-200 font-medium">
                      {CONDITION_LABELS[rule.conditionField] ?? rule.conditionField}{' '}
                      <span className="font-mono text-slate-400">
                        ({rule.conditionOperator} {rule.conditionValue})
                      </span>
                    </span>
                  </div>
                  <ArrowRight className="w-3.5 h-3.5 text-slate-600 hidden md:block" />
                  <div className="px-3 py-2 rounded-lg bg-[#0A0F1E] border border-slate-800">
                    <span className="text-[10px] uppercase tracking-wider text-emerald-400 block">
                      Action
                    </span>
                    <span className="text-slate-200 font-medium">
                      {ACTION_LABELS[rule.actionType] ?? rule.actionType}
                    </span>
                  </div>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* TAB 3: ADAPTIVE REVISION QUEUE */}
      {tab === 'revisions' && data && (
        <div className="bg-[#111827] border border-slate-800 rounded-xl p-5 space-y-4">
          <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
            <div>
              <h3 className="text-sm font-semibold text-slate-100">
                Adaptive Revision Escalation Queue
              </h3>
              <p className="text-xs text-slate-400 mt-0.5">
                Topics scoring below your threshold ({data.preferences.weakTopicThreshold}%) are automatically queued and escalated on repeated low attempts.
              </p>
            </div>
            <button
              type="button"
              disabled={busyAction !== null}
              onClick={() => void handleGenerateWeakQuiz()}
              className="inline-flex items-center gap-2 px-3 py-1.5 rounded-lg bg-violet-600 hover:bg-violet-500 text-xs font-medium text-white"
            >
              <Sparkles className="w-3.5 h-3.5" />
              <span>Practice Top Weak Topic</span>
            </button>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead>
                <tr className="border-b border-slate-800 text-slate-400">
                  <th className="py-2 pr-4 font-medium">Subject</th>
                  <th className="py-2 pr-4 font-medium">Topic</th>
                  <th className="py-2 pr-4 font-medium">Latest Score</th>
                  <th className="py-2 pr-4 font-medium">Failure Streak</th>
                  <th className="py-2 pr-4 font-medium">Priority Score</th>
                  <th className="py-2 font-medium">Revision Status</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-800/60">
                {data.revisionQueue.map((item) => (
                  <tr key={item.id} className="text-slate-300">
                    <td className="py-2.5 pr-4 font-medium text-slate-100">
                      {item.subjectName}
                    </td>
                    <td className="py-2.5 pr-4">{item.topic}</td>
                    <td className="py-2.5 pr-4 font-mono tabular-nums text-rose-400">
                      {Math.round(item.latestScore)}%
                    </td>
                    <td className="py-2.5 pr-4 font-mono tabular-nums">
                      {item.failureStreak}x
                    </td>
                    <td className="py-2.5 pr-4 font-mono tabular-nums font-semibold text-amber-400">
                      {item.priorityScore.toFixed(1)}
                    </td>
                    <td className="py-2.5">
                      <select
                        value={item.status}
                        disabled={busyAction === `rev-${item.id}`}
                        onChange={(e) =>
                          void handleUpdateRevisionStatus(
                            item.id,
                            e.target.value as RevisionQueueItem['status']
                          )
                        }
                        className="px-2.5 py-1 rounded bg-[#0A0F1E] border border-slate-700 text-xs text-slate-200"
                      >
                        <option value="pending">Pending</option>
                        <option value="in_progress">In Progress</option>
                        <option value="completed">Completed</option>
                      </select>
                    </td>
                  </tr>
                ))}
                {data.revisionQueue.length === 0 && (
                  <tr>
                    <td colSpan={6} className="py-8 text-center text-slate-500">
                      No weak topics in the revision queue yet. Submit a quiz or run the Low Quiz Score workflow rule to populate adaptive revisions.
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* TAB 4: WEEKLY PERFORMANCE REPORTS & PREFERENCES */}
      {tab === 'reports' && data && prefsDraft && (
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
          {/* Weekly Reports Column */}
          <div className="lg:col-span-2 bg-[#111827] border border-slate-800 rounded-xl p-5 space-y-4">
            <div className="flex items-center justify-between gap-3">
              <div>
                <h3 className="text-sm font-semibold text-slate-100">
                  Weekly Academic Performance Reports
                </h3>
                <p className="text-xs text-slate-400 mt-0.5">
                  Automatically generated weekly summaries stored in PostgreSQL with Gemini improvement plans.
                </p>
              </div>
              <button
                type="button"
                disabled={busyAction !== null}
                onClick={() => void handleGenerateReport()}
                className="inline-flex items-center gap-2 px-3 py-1.5 rounded-lg bg-blue-600 hover:bg-blue-500 text-xs font-medium text-white shrink-0"
              >
                {busyAction === 'report' ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                ) : (
                  <FileBarChart2 className="w-3.5 h-3.5" />
                )}
                <span>Generate Report Now</span>
              </button>
            </div>

            <div className="space-y-3">
              {data.weeklyReports.map((report) => (
                <div
                  key={report.id}
                  className="bg-[#0A0F1E] border border-slate-800 rounded-lg p-4 space-y-3"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-800 pb-2">
                    <span className="text-xs font-semibold text-slate-100 font-mono">
                      {report.weekStartDate} → {report.weekEndDate}
                    </span>
                    <div className="flex flex-wrap gap-4 text-xs font-mono tabular-nums text-slate-300">
                      <span>Quiz Avg: {report.avgQuizScore}%</span>
                      <span>Study: {report.totalStudyHours}h</span>
                      <span>
                        Tasks: {report.tasksCompleted}/{report.tasksCompleted + report.tasksPending}
                      </span>
                    </div>
                  </div>
                  <p className="text-xs text-slate-200 leading-relaxed">
                    {report.reportSummary}
                  </p>
                  <p className="text-xs text-slate-400 leading-relaxed">
                    <span className="text-blue-400 font-medium">AI Recommendations: </span>
                    {report.aiRecommendations}
                  </p>
                  {report.weakTopicsJson.length > 0 && (
                    <p className="text-[11px] text-amber-300/90">
                      Weak Areas Flagged: {report.weakTopicsJson.join(' · ')}
                    </p>
                  )}
                </div>
              ))}
              {data.weeklyReports.length === 0 && (
                <p className="text-xs text-slate-500 py-8 text-center">
                  No weekly reports stored yet. Click “Generate Report Now” to create your first persisted academic report.
                </p>
              )}
            </div>
          </div>

          {/* Configurable Automation Preferences Column */}
          <form
            onSubmit={handleSavePreferences}
            className="bg-[#111827] border border-slate-800 rounded-xl p-5 space-y-4 h-fit"
          >
            <h3 className="text-sm font-semibold text-slate-100 flex items-center gap-2">
              <Settings2 className="w-4 h-4 text-blue-400" />
              <span>Automation Preferences</span>
            </h3>

            <div className="space-y-3 text-xs">
              {(
                [
                  { key: 'autoScheduleEnabled', label: 'Auto-Recalculate Study Schedules' },
                  { key: 'autoQuizEnabled', label: 'Auto-Generate Weak Topic Quizzes' },
                  { key: 'weeklyReportEnabled', label: 'Weekly AI Performance Reports' },
                  { key: 'autoPdfIntelligence', label: 'Auto-Summarize Uploaded PDFs' },
                ] as const
              ).map((toggle) => (
                <label
                  key={toggle.key}
                  className="flex items-center justify-between gap-2 py-1.5 border-b border-slate-800/70 cursor-pointer"
                >
                  <span className="text-slate-300">{toggle.label}</span>
                  <input
                    type="checkbox"
                    checked={prefsDraft[toggle.key]}
                    onChange={(e) =>
                      setPrefsDraft({ ...prefsDraft, [toggle.key]: e.target.checked })
                    }
                    className="rounded border-slate-700 bg-[#0A0F1E] text-blue-600"
                  />
                </label>
              ))}

              <div>
                <label className="block text-slate-400 mb-1">
                  Weak Topic Threshold (%)
                </label>
                <input
                  type="number"
                  min={20}
                  max={95}
                  value={prefsDraft.weakTopicThreshold}
                  onChange={(e) =>
                    setPrefsDraft({
                      ...prefsDraft,
                      weakTopicThreshold: Number(e.target.value),
                    })
                  }
                  className="w-full px-3 py-2 rounded-lg bg-[#0A0F1E] border border-slate-800 text-slate-100 font-mono tabular-nums"
                />
              </div>

              <div>
                <label className="block text-slate-400 mb-1">
                  Auto-Quiz Frequency (Days)
                </label>
                <input
                  type="number"
                  min={1}
                  max={30}
                  value={prefsDraft.quizFrequencyDays}
                  onChange={(e) =>
                    setPrefsDraft({
                      ...prefsDraft,
                      quizFrequencyDays: Number(e.target.value),
                    })
                  }
                  className="w-full px-3 py-2 rounded-lg bg-[#0A0F1E] border border-slate-800 text-slate-100 font-mono tabular-nums"
                />
              </div>

              <div>
                <label className="block text-slate-400 mb-1">
                  Custom Deadline Reminder Window (Days Before Due)
                </label>
                <input
                  type="number"
                  min={1}
                  max={30}
                  value={prefsDraft.customReminderDays}
                  onChange={(e) =>
                    setPrefsDraft({
                      ...prefsDraft,
                      customReminderDays: Number(e.target.value),
                    })
                  }
                  className="w-full px-3 py-2 rounded-lg bg-[#0A0F1E] border border-slate-800 text-slate-100 font-mono tabular-nums"
                />
                <p className="text-[11px] text-slate-500 mt-1">
                  Standard 3-day, 1-day, and overdue reminders run automatically alongside your custom window.
                </p>
              </div>

              <div>
                <label className="block text-slate-400 mb-1">
                  Attendance Shortage Alert Threshold (%)
                </label>
                <input
                  type="number"
                  min={50}
                  max={95}
                  value={prefsDraft.attendanceThreshold ?? 75}
                  onChange={(e) =>
                    setPrefsDraft({
                      ...prefsDraft,
                      attendanceThreshold: Number(e.target.value),
                    })
                  }
                  className="w-full px-3 py-2 rounded-lg bg-[#0A0F1E] border border-slate-800 text-slate-100 font-mono tabular-nums"
                />
              </div>
            </div>

            <button
              type="submit"
              disabled={busyAction !== null}
              className="w-full py-2 rounded-lg bg-blue-600 hover:bg-blue-500 disabled:opacity-50 text-xs font-medium text-white"
            >
              {busyAction === 'prefs' ? 'Saving...' : 'Save Automation Preferences'}
            </button>
          </form>
        </div>
      )}
    </div>
  );
}
