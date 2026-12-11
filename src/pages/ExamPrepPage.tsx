import React, { useCallback, useEffect, useState } from 'react';
import {
  AlertCircle,
  CheckCircle2,
  ClipboardCheck,
  Clock,
  Loader2,
  Play,
  Plus,
  Sparkles,
  Star,
  Trash2,
} from 'lucide-react';
import { apiClient } from '../services/apiClient';
import type {
  ExamSyllabusItem,
  MockTestAttemptItem,
  MockTestItem,
} from '../types';

export function ExamPrepPage() {
  const [syllabi, setSyllabi] = useState<ExamSyllabusItem[]>([]);
  const [mockTests, setMockTests] = useState<MockTestItem[]>([]);
  const [attempts, setAttempts] = useState<MockTestAttemptItem[]>([]);
  const [activeSyllabusId, setActiveSyllabusId] = useState<number | null>(null);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  // Create syllabus form
  const [subjectName, setSubjectName] = useState('');
  const [examDate, setExamDate] = useState('');
  const [targetScore, setTargetScore] = useState(85);
  const [topicsRaw, setTopicsRaw] = useState('');

  // Mock test runner state
  const [activeTest, setActiveTest] = useState<MockTestItem | null>(null);
  const [answers, setAnswers] = useState<Record<number, number>>({});
  const [secondsLeft, setSecondsLeft] = useState(0);
  const [latestAttempt, setLatestAttempt] = useState<MockTestAttemptItem | null>(null);

  const loadData = useCallback(async () => {
    setLoading(true);
    try {
      const res = await apiClient.getExamPrepOverview();
      setSyllabi(res.syllabi);
      setMockTests(res.mockTests);
      setAttempts(res.attempts);
      if (res.syllabi.length > 0 && activeSyllabusId === null) {
        setActiveSyllabusId(res.syllabi[0].id);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load exam preparation workspace.');
    } finally {
      setLoading(false);
    }
  }, [activeSyllabusId]);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  // Countdown timer for active mock exam
  useEffect(() => {
    if (!activeTest || secondsLeft <= 0) return;
    const timer = setInterval(() => {
      setSecondsLeft((s) => Math.max(0, s - 1));
    }, 1000);
    return () => clearInterval(timer);
  }, [activeTest, secondsLeft]);

  const activeSyllabus = syllabi.find((s) => s.id === activeSyllabusId) ?? syllabi[0] ?? null;

  const handleCreateSyllabus = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!subjectName.trim() || !topicsRaw.trim()) return;
    setBusy('create-syllabus');
    setError(null);
    try {
      const res = await apiClient.createExamSyllabus({
        subjectName: subjectName.trim(),
        examDate: examDate || undefined,
        targetScore: Number(targetScore) || 80,
        topicsRaw: topicsRaw.trim(),
      });
      setSubjectName('');
      setExamDate('');
      setTopicsRaw('');
      setActiveSyllabusId(res.syllabus.id);
      await loadData();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to create exam syllabus.');
    } finally {
      setBusy(null);
    }
  };

  const handleToggleTopic = async (topicId: number, currentCompleted: boolean) => {
    setBusy(`topic-${topicId}`);
    try {
      await apiClient.updateExamTopic(topicId, { completed: !currentCompleted });
      await loadData();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to update topic.');
    } finally {
      setBusy(null);
    }
  };

  const handleToggleImportant = async (topicId: number, currentImportant: boolean) => {
    setBusy(`imp-${topicId}`);
    try {
      await apiClient.updateExamTopic(topicId, { isImportant: !currentImportant });
      await loadData();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to update topic priority.');
    } finally {
      setBusy(null);
    }
  };

  const handleGenerateAiPlan = async (syllabusId: number) => {
    setBusy('ai-plan');
    setError(null);
    try {
      await apiClient.generateExamAiPlan(syllabusId);
      await loadData();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to generate AI revision plan.');
    } finally {
      setBusy(null);
    }
  };

  const handleGenerateMockTest = async (syllabusId: number) => {
    setBusy('mock-gen');
    setError(null);
    try {
      const res = await apiClient.generateMockTest({
        syllabusId,
        questionCount: 6,
        durationMinutes: 12,
      });
      setMockTests((prev) => [res.mockTest, ...prev]);
      setActiveTest(res.mockTest);
      setAnswers({});
      setLatestAttempt(null);
      setSecondsLeft(res.mockTest.durationMinutes * 60);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to generate mock test.');
    } finally {
      setBusy(null);
    }
  };

  const handleSubmitMockTest = async () => {
    if (!activeTest) return;
    setBusy('mock-submit');
    setError(null);
    try {
      const totalSeconds = activeTest.durationMinutes * 60;
      const elapsed = Math.max(5, totalSeconds - secondsLeft);
      const formattedAnswers = activeTest.questionsJson.map((q) => ({
        questionIndex: q.index,
        selectedIndex: answers[q.index] ?? -1,
      }));
      const res = await apiClient.submitMockTest(activeTest.id, {
        answers: formattedAnswers,
        timeTakenSeconds: elapsed,
      });
      setLatestAttempt(res.attempt);
      setActiveTest(null);
      await loadData();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to submit mock test.');
    } finally {
      setBusy(null);
    }
  };

  const handleDeleteSyllabus = async (id: number) => {
    await apiClient.deleteExamSyllabus(id);
    if (activeSyllabusId === id) setActiveSyllabusId(null);
    await loadData();
  };

  const formatTimer = (sec: number) => {
    const m = Math.floor(sec / 60);
    const s = sec % 60;
    return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
  };

  return (
    <div className="space-y-6">
      <div>
        <h2 className="font-display text-xl font-semibold text-slate-100">
          AI Exam Preparation Mode
        </h2>
        <p className="text-xs text-slate-400 mt-1">
          Organize subject syllabi, track topic mastery, extract high-yield revision plans from notes, take timed mock exams, and monitor your explainable preparedness score.
        </p>
      </div>

      {error && (
        <div className="p-3.5 rounded-xl bg-rose-950/30 border border-rose-800/70 text-xs text-rose-300 flex items-center gap-2">
          <AlertCircle className="w-4 h-4 shrink-0" />
          <span>{error}</span>
        </div>
      )}

      {/* Active Timed Mock Exam View */}
      {activeTest && (
        <section className="bg-[#111827] border border-blue-500/40 rounded-xl p-6 space-y-5">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-slate-800 pb-3">
            <div>
              <p className="text-[11px] font-mono uppercase text-blue-400">
                Timed Mock Examination · {activeTest.subjectName}
              </p>
              <h3 className="text-base font-semibold text-slate-100">{activeTest.title}</h3>
            </div>
            <div className="flex items-center gap-3">
              <span className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#0A0F1E] border border-slate-700 font-mono text-xs text-amber-300 tabular-nums">
                <Clock className="w-3.5 h-3.5" />
                <span>{formatTimer(secondsLeft)}</span>
              </span>
              <button
                type="button"
                onClick={() => setActiveTest(null)}
                className="text-xs text-slate-400 hover:text-slate-200"
              >
                Cancel
              </button>
            </div>
          </div>

          <div className="space-y-4">
            {activeTest.questionsJson.map((q) => (
              <div
                key={q.index}
                className="p-4 rounded-lg bg-[#0A0F1E] border border-slate-800 space-y-2.5"
              >
                <p className="text-[11px] font-mono text-violet-400">
                  Q{q.index + 1} · {q.topic}
                </p>
                <p className="text-xs font-medium text-slate-100">{q.questionText}</p>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 pt-1">
                  {q.options.map((opt, optIdx) => {
                    const selected = answers[q.index] === optIdx;
                    return (
                      <button
                        key={optIdx}
                        type="button"
                        onClick={() =>
                          setAnswers((prev) => ({ ...prev, [q.index]: optIdx }))
                        }
                        className={`text-left px-3 py-2 rounded-lg border text-xs transition-colors ${
                          selected
                            ? 'bg-blue-600/20 border-blue-500 text-blue-200'
                            : 'bg-[#111827] border-slate-800 text-slate-300 hover:border-slate-700'
                        }`}
                      >
                        {opt}
                      </button>
                    );
                  })}
                </div>
              </div>
            ))}
          </div>

          <div className="flex justify-end">
            <button
              type="button"
              disabled={busy === 'mock-submit'}
              onClick={() => void handleSubmitMockTest()}
              className="px-5 py-2.5 rounded-lg bg-emerald-600 hover:bg-emerald-500 disabled:opacity-50 text-xs font-medium text-white"
            >
              {busy === 'mock-submit' ? 'Grading Mock Exam...' : 'Submit & Grade Mock Exam'}
            </button>
          </div>
        </section>
      )}

      {/* Latest Mock Result Banner */}
      {latestAttempt && (
        <section className="bg-[#111827] border border-emerald-700/50 rounded-xl p-5 space-y-2">
          <div className="flex items-center justify-between">
            <h3 className="text-sm font-semibold text-emerald-300">
              Mock Test Graded: {latestAttempt.score}/{latestAttempt.totalQuestions} (
              {latestAttempt.percentage}%)
            </h3>
            <span className="font-mono text-xs text-slate-400 tabular-nums">
              {Math.round(latestAttempt.timeTakenSeconds / 60)}m{' '}
              {latestAttempt.timeTakenSeconds % 60}s
            </span>
          </div>
          {latestAttempt.weakTopicsJson.length > 0 ? (
            <p className="text-xs text-amber-300">
              Weak topics identified for revision: {latestAttempt.weakTopicsJson.join(' · ')}
            </p>
          ) : (
            <p className="text-xs text-slate-300">
              No weak topics detected — strong accuracy across all tested syllabus areas.
            </p>
          )}
        </section>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        {/* Left: Create & Select Syllabus */}
        <div className="lg:col-span-4 space-y-4">
          <form
            onSubmit={handleCreateSyllabus}
            className="bg-[#111827] border border-slate-800/90 rounded-xl p-5 space-y-3"
          >
            <h3 className="text-sm font-semibold text-slate-100 flex items-center gap-2">
              <Plus className="w-4 h-4 text-blue-400" />
              <span>Add Exam Syllabus</span>
            </h3>
            <input
              type="text"
              required
              value={subjectName}
              onChange={(e) => setSubjectName(e.target.value)}
              placeholder="Subject Name (e.g., Computer Networks)"
              className="w-full px-3 py-2 rounded-lg bg-[#0A0F1E] border border-slate-800 text-xs text-slate-100"
            />
            <div className="grid grid-cols-2 gap-2">
              <input
                type="date"
                value={examDate}
                onChange={(e) => setExamDate(e.target.value)}
                aria-label="Exam date"
                className="px-3 py-2 rounded-lg bg-[#0A0F1E] border border-slate-800 text-xs text-slate-100 font-mono"
              />
              <input
                type="number"
                min={40}
                max={100}
                value={targetScore}
                onChange={(e) => setTargetScore(Number(e.target.value))}
                aria-label="Target score percentage"
                className="px-3 py-2 rounded-lg bg-[#0A0F1E] border border-slate-800 text-xs text-slate-100 font-mono tabular-nums"
              />
            </div>
            <textarea
              rows={4}
              required
              value={topicsRaw}
              onChange={(e) => setTopicsRaw(e.target.value)}
              placeholder="Enter syllabus topics separated by commas or newlines (e.g., OSI Model, TCP Congestion Control, Routing Algorithms, DNS & HTTP)"
              className="w-full p-3 rounded-lg bg-[#0A0F1E] border border-slate-800 text-xs text-slate-100"
            />
            <button
              type="submit"
              disabled={busy === 'create-syllabus'}
              className="w-full py-2 rounded-lg bg-blue-600 hover:bg-blue-500 disabled:opacity-50 text-xs font-medium text-white"
            >
              {busy === 'create-syllabus' ? 'Organizing Syllabus...' : 'Save Syllabus'}
            </button>
          </form>

          {/* Syllabus List */}
          <div className="bg-[#111827] border border-slate-800/90 rounded-xl p-4 space-y-2">
            <h3 className="text-xs font-semibold uppercase tracking-wider text-slate-400">
              Tracked Exam Syllabi
            </h3>
            {loading && syllabi.length === 0 ? (
              <p className="text-xs text-slate-500">Loading syllabi...</p>
            ) : syllabi.length === 0 ? (
              <p className="text-xs text-slate-500 py-4 text-center">
                No exam syllabi added yet.
              </p>
            ) : (
              <div className="divide-y divide-slate-800/80">
                {syllabi.map((s) => (
                  <div key={s.id} className="py-2.5 flex items-center justify-between gap-2">
                    <button
                      type="button"
                      onClick={() => setActiveSyllabusId(s.id)}
                      className={`text-left min-w-0 flex-1 ${
                        activeSyllabus?.id === s.id ? 'text-blue-400' : 'text-slate-200'
                      }`}
                    >
                      <p className="text-xs font-semibold truncate">{s.subjectName}</p>
                      <p className="text-[11px] text-slate-400 tabular-nums">
                        Readiness {s.readinessScore}% · {s.examDate || 'No date'}
                      </p>
                    </button>
                    <button
                      type="button"
                      onClick={() => void handleDeleteSyllabus(s.id)}
                      aria-label={`Delete ${s.subjectName}`}
                      className="p-1 text-slate-500 hover:text-rose-400"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>

        {/* Right: Active Syllabus Detail, Readiness Score, AI Revision & Mock Tests */}
        <div className="lg:col-span-8 space-y-6">
          {activeSyllabus ? (
            <>
              <div className="bg-[#111827] border border-slate-800/90 rounded-xl p-5 space-y-4">
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 border-b border-slate-800 pb-4">
                  <div>
                    <h3 className="text-base font-semibold text-slate-100">
                      {activeSyllabus.subjectName}
                    </h3>
                    <p className="text-xs text-slate-400 mt-0.5 tabular-nums">
                      Exam: {activeSyllabus.examDate || 'TBD'} · Target Score:{' '}
                      {activeSyllabus.targetScore}%
                    </p>
                  </div>
                  <div className="text-left sm:text-right">
                    <p className="text-[11px] text-slate-400">Explainable Readiness Indicator</p>
                    <p className="font-mono text-2xl font-bold text-blue-400 tabular-nums">
                      {activeSyllabus.readinessScore}%
                    </p>
                  </div>
                </div>

                <p className="text-xs text-slate-300 bg-[#0A0F1E] border border-slate-800 rounded-lg p-3">
                  {activeSyllabus.readinessSummary}
                </p>

                <div className="flex flex-wrap gap-2">
                  <button
                    type="button"
                    disabled={busy !== null}
                    onClick={() => void handleGenerateAiPlan(activeSyllabus.id)}
                    className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-violet-600 hover:bg-violet-500 disabled:opacity-50 text-xs font-medium text-white whitespace-nowrap"
                  >
                    {busy === 'ai-plan' ? (
                      <Loader2 className="w-3.5 h-3.5 animate-spin" />
                    ) : (
                      <Sparkles className="w-3.5 h-3.5" />
                    )}
                    <span>Generate AI Revision Plan &amp; Important Topics</span>
                  </button>
                  <button
                    type="button"
                    disabled={busy !== null}
                    onClick={() => void handleGenerateMockTest(activeSyllabus.id)}
                    className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-blue-600 hover:bg-blue-500 disabled:opacity-50 text-xs font-medium text-white whitespace-nowrap"
                  >
                    {busy === 'mock-gen' ? (
                      <Loader2 className="w-3.5 h-3.5 animate-spin" />
                    ) : (
                      <Play className="w-3.5 h-3.5" />
                    )}
                    <span>Start Timed Mock Exam</span>
                  </button>
                </div>

                {/* Syllabus Topics Checklist */}
                <div className="divide-y divide-slate-800/80 pt-2">
                  {activeSyllabus.topics.map((topic) => (
                    <div
                      key={topic.id}
                      className="py-2.5 flex items-center justify-between gap-3 text-xs"
                    >
                      <button
                        type="button"
                        onClick={() => void handleToggleTopic(topic.id, topic.completed)}
                        className="flex items-center gap-2.5 text-left min-w-0 flex-1"
                      >
                        <CheckCircle2
                          className={`w-4 h-4 shrink-0 ${
                            topic.completed ? 'text-emerald-400' : 'text-slate-600'
                          }`}
                        />
                        <div className="min-w-0">
                          <p
                            className={`font-medium truncate ${
                              topic.completed ? 'line-through text-slate-500' : 'text-slate-200'
                            }`}
                          >
                            {topic.topicName}
                          </p>
                          <p className="text-[11px] text-slate-500">
                            {topic.unitName} · Weightage: {topic.weightage}
                          </p>
                        </div>
                      </button>
                      <button
                        type="button"
                        onClick={() => void handleToggleImportant(topic.id, topic.isImportant)}
                        title="Toggle high-priority topic"
                        className={`inline-flex items-center gap-1 px-2 py-1 rounded text-[11px] whitespace-nowrap ${
                          topic.isImportant
                            ? 'text-amber-300 bg-amber-950/30 border border-amber-800/50'
                            : 'text-slate-500 hover:text-slate-300'
                        }`}
                      >
                        <Star className="w-3 h-3" />
                        <span>{topic.isImportant ? 'High-Yield' : 'Mark Priority'}</span>
                      </button>
                    </div>
                  ))}
                </div>
              </div>

              {/* AI Important Topics & Revision Plan */}
              {(activeSyllabus.importantTopicsJson.length > 0 ||
                activeSyllabus.revisionPlanJson.length > 0) && (
                <div className="bg-[#111827] border border-slate-800/90 rounded-xl p-5 space-y-4">
                  {activeSyllabus.importantTopicsJson.length > 0 && (
                    <div>
                      <h4 className="text-xs font-semibold uppercase tracking-wider text-amber-300 mb-2">
                        Extracted Important Topics (From Syllabus &amp; Materials)
                      </h4>
                      <p className="text-xs text-slate-200 leading-relaxed">
                        {activeSyllabus.importantTopicsJson.join(' · ')}
                      </p>
                    </div>
                  )}

                  {activeSyllabus.revisionPlanJson.length > 0 && (
                    <div className="space-y-2.5">
                      <h4 className="text-xs font-semibold uppercase tracking-wider text-blue-400">
                        AI Exam Revision Schedule
                      </h4>
                      <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                        {activeSyllabus.revisionPlanJson.map((day, idx) => (
                          <div
                            key={idx}
                            className="p-3.5 rounded-lg bg-[#0A0F1E] border border-slate-800 space-y-1.5"
                          >
                            <div className="flex items-center justify-between text-xs">
                              <span className="font-semibold text-slate-100">{day.day}</span>
                              <span className="font-mono text-blue-400 tabular-nums">
                                {day.hours}h
                              </span>
                            </div>
                            <p className="text-[11px] text-violet-300">
                              {day.focusTopics.join(' · ')}
                            </p>
                            <p className="text-xs text-slate-400">{day.strategy}</p>
                          </div>
                        ))}
                      </div>
                    </div>
                  )}
                </div>
              )}

              {/* Mock Test Attempts History */}
              <div className="bg-[#111827] border border-slate-800/90 rounded-xl p-5 space-y-3">
                <h3 className="text-sm font-semibold text-slate-100 flex items-center gap-2">
                  <ClipboardCheck className="w-4 h-4 text-blue-400" />
                  <span>Mock Examinations &amp; Recent Attempts</span>
                </h3>
                {mockTests.length === 0 ? (
                  <p className="text-xs text-slate-500">
                    Generate a timed mock exam above to benchmark your preparedness.
                  </p>
                ) : (
                  <div className="divide-y divide-slate-800/80">
                    {mockTests.map((t) => {
                      const att = attempts.find((a) => a.mockTestId === t.id);
                      return (
                        <div
                          key={t.id}
                          className="py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs"
                        >
                          <div>
                            <p className="font-medium text-slate-100">{t.title}</p>
                            <p className="text-[11px] text-slate-400 tabular-nums">
                              {t.totalQuestions} questions · {t.durationMinutes} min
                              {att ? ` · Last score: ${att.percentage}%` : ' · Not attempted yet'}
                            </p>
                          </div>
                          <button
                            type="button"
                            onClick={() => {
                              setActiveTest(t);
                              setAnswers({});
                              setLatestAttempt(null);
                              setSecondsLeft(t.durationMinutes * 60);
                            }}
                            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#0A0F1E] border border-slate-700 hover:border-blue-500/40 text-blue-400 whitespace-nowrap"
                          >
                            <Play className="w-3 h-3" />
                            <span>{att ? 'Retake Mock' : 'Take Mock'}</span>
                          </button>
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
            </>
          ) : (
            <div className="bg-[#111827] border border-slate-800/90 rounded-xl p-10 text-center text-xs text-slate-400">
              Add an exam syllabus on the left to unlock topic checklists, AI revision schedules, timed mock tests, and explainable readiness scoring.
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
