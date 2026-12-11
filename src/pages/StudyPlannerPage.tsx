import React, { useCallback, useEffect, useState } from 'react';
import {
  CalendarDays,
  CheckCircle2,
  Circle,
  Plus,
  Sparkles,
  Trash2,
} from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { apiClient } from '../services/apiClient';
import type { StudyPlanItem } from '../types';

interface SubjectPlanInput {
  subjectName: string;
  examDate: string;
  difficulty: 'easy' | 'medium' | 'hard';
  pendingTopics: string;
}

export function StudyPlannerPage() {
  const { enrollments, subjects } = useAuth();
  const [plans, setPlans] = useState<StudyPlanItem[]>([]);
  const [activePlanId, setActivePlanId] = useState<number | null>(null);
  const [title, setTitle] = useState('Adaptive End-Sem Revision Timetable');
  const [dailyHours, setDailyHours] = useState(4);
  const [daysCount, setDaysCount] = useState(7);
  const [focusNotes, setFocusNotes] = useState('');
  const [subjectsInput, setSubjectsInput] = useState<SubjectPlanInput[]>([]);
  const [generating, setGenerating] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // Add custom session inline form
  const [customTopic, setCustomTopic] = useState('');
  const [customSubject, setCustomSubject] = useState('Operating Systems');
  const [customDate, setCustomDate] = useState(new Date().toISOString().slice(0, 10));
  const [customHours, setCustomHours] = useState(1.5);

  const loadPlans = useCallback(async () => {
    try {
      const res = await apiClient.listStudyPlans();
      const list = res?.studyPlans ?? [];
      setPlans(list);
      if (list.length > 0) {
        setActivePlanId((prev) => prev ?? list[0].id);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load study plans.');
    }
  }, []);

  useEffect(() => {
    void loadPlans();
  }, [loadPlans]);

  useEffect(() => {
    if (subjectsInput.length === 0) {
      if (enrollments.length > 0) {
        setSubjectsInput(
          enrollments.map((e) => ({
            subjectName: e.name,
            examDate: e.examDate || '',
            difficulty: (e.difficulty as 'easy' | 'medium' | 'hard') || 'medium',
            pendingTopics: '',
          }))
        );
      } else if (subjects.length > 0) {
        setSubjectsInput(
          subjects.slice(0, 3).map((s) => ({
            subjectName: s.name,
            examDate: '',
            difficulty: (s.difficulty as 'easy' | 'medium' | 'hard') || 'medium',
            pendingTopics: '',
          }))
        );
      }
    }
  }, [enrollments, subjects, subjectsInput.length]);

  const activePlan = plans.find((p) => p.id === activePlanId) ?? null;

  const handleGenerate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (subjectsInput.length === 0) return;
    setGenerating(true);
    setError(null);
    try {
      const res = await apiClient.generateStudyPlan({
        title,
        dailyHours,
        daysCount,
        focusNotes,
        subjectsInput,
      });
      const createdPlan = res?.studyPlan;
      if (!createdPlan) {
        throw new Error('Failed to generate study plan. Please retry.');
      }
      setPlans((prev) => [createdPlan, ...prev]);
      setActivePlanId(createdPlan.id);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to generate study plan.');
    } finally {
      setGenerating(false);
    }
  };

  const handleToggleSession = async (sessionId: number, currentCompleted: boolean, durationHours: number) => {
    const res = await apiClient.updateStudySession(sessionId, {
      completed: !currentCompleted,
      actualHours: !currentCompleted ? durationHours : 0,
    });
    const updatedSession = res?.session;
    if (!updatedSession) return;
    setPlans((prev) =>
      prev.map((p) => ({
        ...p,
        sessions: p.sessions.map((s) => (s.id === sessionId ? updatedSession : s)),
      }))
    );
  };

  const handleAddCustomSession = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activePlan || !customTopic.trim()) return;
    const res = await apiClient.addStudySession(activePlan.id, {
      subjectName: customSubject,
      dayLabel: 'Custom',
      sessionDate: customDate,
      topic: customTopic.trim(),
      durationHours: customHours,
    });
    const createdSession = res?.session;
    if (!createdSession) return;
    setPlans((prev) =>
      prev.map((p) =>
        p.id === activePlan.id ? { ...p, sessions: [...p.sessions, createdSession] } : p
      )
    );
    setCustomTopic('');
  };

  const handleDeletePlan = async (planId: number) => {
    await apiClient.deleteStudyPlan(planId);
    setPlans((prev) => prev.filter((p) => p.id !== planId));
    if (activePlanId === planId) setActivePlanId(null);
  };

  return (
    <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
      {/* Left: Generator & Saved Plans */}
      <div className="lg:col-span-5 space-y-5">
        <form
          onSubmit={handleGenerate}
          className="bg-[#111827] border border-slate-800/90 rounded-xl p-5 space-y-3.5"
        >
          <div className="flex items-center gap-2">
            <Sparkles className="w-4 h-4 text-blue-400" />
            <h2 className="font-display text-sm font-semibold text-slate-100">
              AI Adaptive Study Plan Generator
            </h2>
          </div>
          <p className="text-xs text-slate-400">
            Automatically incorporates weak subjects &amp; priority scores from your Adaptive Learning Engine.
          </p>

          <div>
            <label className="block text-xs text-slate-400 mb-1">Plan Title</label>
            <input
              type="text"
              required
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              className="w-full px-3 py-2 rounded-lg bg-[#0A0F1E] border border-slate-800 text-xs text-slate-100"
            />
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block text-xs text-slate-400 mb-1">Daily Hours</label>
              <input
                type="number"
                min={1}
                max={16}
                step={0.5}
                value={dailyHours}
                onChange={(e) => setDailyHours(Number(e.target.value))}
                className="w-full px-3 py-2 rounded-lg bg-[#0A0F1E] border border-slate-800 text-xs text-slate-100 font-mono"
              />
            </div>
            <div>
              <label className="block text-xs text-slate-400 mb-1">Days Horizon</label>
              <input
                type="number"
                min={3}
                max={14}
                value={daysCount}
                onChange={(e) => setDaysCount(Number(e.target.value))}
                className="w-full px-3 py-2 rounded-lg bg-[#0A0F1E] border border-slate-800 text-xs text-slate-100 font-mono"
              />
            </div>
          </div>

          <div className="space-y-2">
            <div className="flex items-center justify-between">
              <label className="text-xs text-slate-400">Subjects &amp; Exam Dates</label>
              <button
                type="button"
                onClick={() =>
                  setSubjectsInput((prev) => [
                    ...prev,
                    { subjectName: 'Computer Networks', examDate: '', difficulty: 'medium', pendingTopics: '' },
                  ])
                }
                className="text-xs text-blue-400 hover:text-blue-300"
              >
                + Add subject
              </button>
            </div>
            <div className="space-y-2 max-h-56 overflow-y-auto pr-1">
              {subjectsInput.map((item, idx) => (
                <div
                  key={idx}
                  className="p-2.5 rounded-lg bg-[#0A0F1E] border border-slate-800 space-y-2"
                >
                  <div className="flex items-center gap-2">
                    <input
                      type="text"
                      value={item.subjectName}
                      onChange={(e) =>
                        setSubjectsInput((prev) =>
                          prev.map((x, i) => (i === idx ? { ...x, subjectName: e.target.value } : x))
                        )
                      }
                      className="flex-1 px-2.5 py-1.5 rounded bg-[#111827] border border-slate-800 text-xs text-slate-100"
                    />
                    <input
                      type="date"
                      value={item.examDate}
                      onChange={(e) =>
                        setSubjectsInput((prev) =>
                          prev.map((x, i) => (i === idx ? { ...x, examDate: e.target.value } : x))
                        )
                      }
                      className="px-2 py-1.5 rounded bg-[#111827] border border-slate-800 text-xs text-slate-200 font-mono"
                    />
                  </div>
                  <div className="flex items-center gap-2">
                    <select
                      value={item.difficulty}
                      onChange={(e) =>
                        setSubjectsInput((prev) =>
                          prev.map((x, i) =>
                            i === idx
                              ? { ...x, difficulty: e.target.value as 'easy' | 'medium' | 'hard' }
                              : x
                          )
                        )
                      }
                      className="px-2 py-1 rounded bg-[#111827] border border-slate-800 text-[11px] text-slate-200"
                    >
                      <option value="easy">Easy</option>
                      <option value="medium">Medium</option>
                      <option value="hard">Hard</option>
                    </select>
                    <input
                      type="text"
                      value={item.pendingTopics}
                      onChange={(e) =>
                        setSubjectsInput((prev) =>
                          prev.map((x, i) => (i === idx ? { ...x, pendingTopics: e.target.value } : x))
                        )
                      }
                      placeholder="Pending topics (optional)"
                      className="flex-1 px-2.5 py-1 rounded bg-[#111827] border border-slate-800 text-[11px] text-slate-200"
                    />
                  </div>
                </div>
              ))}
            </div>
          </div>

          <input
            type="text"
            value={focusNotes}
            onChange={(e) => setFocusNotes(e.target.value)}
            placeholder="Focus preference (e.g., extra morning problem solving)"
            className="w-full px-3 py-2 rounded-lg bg-[#0A0F1E] border border-slate-800 text-xs text-slate-100"
          />

          <button
            type="submit"
            disabled={generating}
            className="w-full inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-lg bg-blue-600 hover:bg-blue-500 text-xs font-medium text-white disabled:opacity-60"
          >
            <CalendarDays className="w-3.5 h-3.5" />
            <span>{generating ? 'Synthesizing Schedule...' : 'Generate Adaptive Timetable'}</span>
          </button>
        </form>

        <section className="bg-[#111827] border border-slate-800/90 rounded-xl p-5 space-y-2.5">
          <h3 className="font-display text-sm font-semibold text-slate-100">
            Saved Study Plans ({plans.length})
          </h3>
          {plans.map((p) => {
            const doneCount = p.sessions.filter((s) => s.completed).length;
            return (
              <div
                key={p.id}
                onClick={() => setActivePlanId(p.id)}
                className={`p-3 rounded-lg border cursor-pointer flex items-center justify-between gap-2 ${
                  activePlanId === p.id
                    ? 'bg-blue-600/15 border-blue-500/40'
                    : 'bg-[#0A0F1E] border-slate-800/80'
                }`}
              >
                <div className="min-w-0">
                  <p className="text-xs font-medium text-slate-100 truncate">{p.title}</p>
                  <p className="text-[11px] text-slate-400 tabular-nums">
                    {doneCount}/{p.sessions.length} sessions · {p.dailyHours}h/day
                  </p>
                </div>
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    void handleDeletePlan(p.id);
                  }}
                  className="text-slate-500 hover:text-rose-400"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                </button>
              </div>
            );
          })}
        </section>
      </div>

      {/* Right: Study Schedule Sessions */}
      <div className="lg:col-span-7 bg-[#111827] border border-slate-800/90 rounded-xl p-6 space-y-5">
        {error && (
          <div className="p-3 rounded-lg bg-red-950/50 border border-red-900/70 text-xs text-red-300">
            {error}
          </div>
        )}

        {!activePlan ? (
          <div className="py-24 text-center space-y-2">
            <CalendarDays className="w-6 h-6 text-slate-500 mx-auto" />
            <p className="text-sm font-medium text-slate-300">No Study Plan Selected</p>
            <p className="text-xs text-slate-500">
              Generate an adaptive schedule on the left or load the demonstration dataset from Dashboard.
            </p>
          </div>
        ) : (
          <>
            <div className="pb-4 border-b border-slate-800 flex flex-wrap items-center justify-between gap-3">
              <div>
                <h2 className="font-display text-lg font-semibold text-slate-100">
                  {activePlan.title}
                </h2>
                <p className="text-xs text-slate-400 mt-0.5">{activePlan.focusNotes}</p>
              </div>
              <span className="text-xs font-mono tabular-nums text-blue-400">
                {activePlan.sessions.filter((s) => s.completed).length}/{activePlan.sessions.length} Completed
              </span>
            </div>

            <div className="space-y-3">
              {activePlan.sessions.map((s) => (
                <div
                  key={s.id}
                  className={`p-4 rounded-xl border transition-colors ${
                    s.completed
                      ? 'bg-emerald-950/15 border-emerald-900/40'
                      : 'bg-[#0A0F1E] border-slate-800'
                  }`}
                >
                  <div className="flex items-start justify-between gap-3">
                    <button
                      type="button"
                      onClick={() => void handleToggleSession(s.id, s.completed, s.durationHours)}
                      className="flex items-start gap-3 text-left min-w-0"
                    >
                      {s.completed ? (
                        <CheckCircle2 className="w-4 h-4 text-emerald-400 mt-0.5 shrink-0" />
                      ) : (
                        <Circle className="w-4 h-4 text-slate-500 mt-0.5 shrink-0" />
                      )}
                      <div className="min-w-0">
                        <div className="flex flex-wrap items-center gap-2 text-[11px] text-slate-400">
                          <span className="font-mono text-blue-400">
                            {s.dayLabel} ({s.sessionDate})
                          </span>
                          <span>·</span>
                          <span className="text-violet-300">{s.sessionType}</span>
                          <span>·</span>
                          <span className="font-mono tabular-nums">{s.durationHours}h</span>
                        </div>
                        <p
                          className={`mt-1 text-sm font-medium ${
                            s.completed ? 'line-through text-slate-500' : 'text-slate-100'
                          }`}
                        >
                          {s.subjectName}: {s.topic}
                        </p>
                        <p className="mt-1 text-xs text-slate-400">
                          {s.notes} · <span className="text-slate-500">Break: {s.breakSuggestion}</span>
                        </p>
                      </div>
                    </button>

                    <span className="text-[11px] font-mono text-slate-500 shrink-0">
                      P{s.priorityRank}
                    </span>
                  </div>
                </div>
              ))}
            </div>

            {/* Add Custom Session */}
            <form
              onSubmit={handleAddCustomSession}
              className="pt-4 border-t border-slate-800 grid grid-cols-1 sm:grid-cols-12 gap-2.5 items-end"
            >
              <div className="sm:col-span-3">
                <label className="block text-[11px] text-slate-400 mb-1">Subject</label>
                <input
                  type="text"
                  value={customSubject}
                  onChange={(e) => setCustomSubject(e.target.value)}
                  className="w-full px-2.5 py-2 rounded-lg bg-[#0A0F1E] border border-slate-800 text-xs text-slate-100"
                />
              </div>
              <div className="sm:col-span-4">
                <label className="block text-[11px] text-slate-400 mb-1">Custom Topic</label>
                <input
                  type="text"
                  value={customTopic}
                  onChange={(e) => setCustomTopic(e.target.value)}
                  placeholder="Revision session topic..."
                  className="w-full px-2.5 py-2 rounded-lg bg-[#0A0F1E] border border-slate-800 text-xs text-slate-100"
                />
              </div>
              <div className="sm:col-span-3">
                <label className="block text-[11px] text-slate-400 mb-1">Date</label>
                <input
                  type="date"
                  value={customDate}
                  onChange={(e) => setCustomDate(e.target.value)}
                  className="w-full px-2.5 py-2 rounded-lg bg-[#0A0F1E] border border-slate-800 text-xs text-slate-100 font-mono"
                />
              </div>
              <div className="sm:col-span-2">
                <button
                  type="submit"
                  className="w-full inline-flex items-center justify-center gap-1 px-3 py-2 rounded-lg bg-slate-800 hover:bg-slate-700 text-xs font-medium text-slate-100"
                >
                  <Plus className="w-3.5 h-3.5" />
                  <span>Add</span>
                </button>
              </div>
            </form>
          </>
        )}
      </div>
    </div>
  );
}
