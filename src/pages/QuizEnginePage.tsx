import React, { useCallback, useEffect, useState } from 'react';
import {
  BookOpen,
  CheckCircle2,
  Clock,
  Play,
  Sparkles,
  Trash2,
  XCircle,
} from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { apiClient } from '../services/apiClient';
import type { QuizItem } from '../types';

export function QuizEnginePage() {
  const { subjects } = useAuth();
  const [quizzes, setQuizzes] = useState<QuizItem[]>([]);
  const [activeQuizId, setActiveQuizId] = useState<number | null>(null);
  const [subjectName, setSubjectName] = useState('Operating Systems');
  const [topic, setTopic] = useState('');
  const [difficulty, setDifficulty] = useState<'easy' | 'medium' | 'hard'>('medium');
  const [questionCount, setQuestionCount] = useState(5);
  const [timeLimitMinutes, setTimeLimitMinutes] = useState(10);
  const [generating, setGenerating] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [currentIdx, setCurrentIdx] = useState(0);
  const [answers, setAnswers] = useState<Record<number, number>>({});
  const [secondsLeft, setSecondsLeft] = useState(0);
  const [elapsedSeconds, setElapsedSeconds] = useState(0);
  const [error, setError] = useState<string | null>(null);

  const loadQuizzes = useCallback(async () => {
    try {
      const res = await apiClient.listQuizzes();
      const list = res?.quizzes ?? [];
      setQuizzes(list);
      if (list.length > 0) {
        setActiveQuizId((prev) => prev ?? list[0].id);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load quizzes.');
    }
  }, []);

  useEffect(() => {
    void loadQuizzes();
  }, [loadQuizzes]);

  const activeQuiz = quizzes.find((q) => q.id === activeQuizId) ?? null;
  const isInProgress = activeQuiz?.latestAttempt?.status === 'in_progress';

  useEffect(() => {
    if (!activeQuiz || !isInProgress) return;
    setSecondsLeft(activeQuiz.timeLimitMinutes * 60);
    setElapsedSeconds(0);
    setCurrentIdx(0);
    setAnswers({});
  }, [activeQuiz?.id, isInProgress, activeQuiz?.timeLimitMinutes]);

  useEffect(() => {
    if (!isInProgress || !activeQuiz) return;
    const timer = window.setInterval(() => {
      setSecondsLeft((prev) => Math.max(0, prev - 1));
      setElapsedSeconds((prev) => prev + 1);
    }, 1000);
    return () => window.clearInterval(timer);
  }, [isInProgress, activeQuiz]);

  const handleGenerate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!topic.trim()) return;
    setGenerating(true);
    setError(null);

    const matchedSub = subjects.find((s) => s.name === subjectName);
    try {
      const res = await apiClient.generateQuiz({
        subjectId: matchedSub?.id ?? null,
        subjectName,
        topic: topic.trim(),
        difficulty,
        questionCount,
        timeLimitMinutes,
      });
      const createdQuiz = res?.quiz;
      if (!createdQuiz) {
        throw new Error('Failed to generate quiz questions. Please retry.');
      }
      setQuizzes((prev) => [createdQuiz, ...prev]);
      setActiveQuizId(createdQuiz.id);
      setTopic('');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to generate quiz.');
    } finally {
      setGenerating(false);
    }
  };

  const handleSubmit = async () => {
    if (!activeQuiz?.latestAttempt || submitting) return;
    setSubmitting(true);
    setError(null);
    try {
      const payload = {
        answers: activeQuiz.questions.map((q) => ({
          questionId: q.id,
          selectedIndex: answers[q.id] ?? -1,
        })),
        timeTakenSeconds: elapsedSeconds,
      };
      await apiClient.submitQuiz(activeQuiz.latestAttempt.id, payload);
      const res = await apiClient.listQuizzes();
      setQuizzes(res.quizzes);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to submit quiz.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleDelete = async (id: number) => {
    await apiClient.deleteQuiz(id);
    setQuizzes((prev) => prev.filter((q) => q.id !== id));
    if (activeQuizId === id) setActiveQuizId(null);
  };

  const formatTimer = (sec: number) => {
    const m = Math.floor(sec / 60);
    const s = sec % 60;
    return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
  };

  return (
    <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
      {/* Left: Quiz Generator & History */}
      <div className="lg:col-span-4 space-y-5">
        <form
          onSubmit={handleGenerate}
          className="bg-[#111827] border border-slate-800/90 rounded-xl p-5 space-y-3.5"
        >
          <div className="flex items-center gap-2">
            <Sparkles className="w-4 h-4 text-blue-400" />
            <h2 className="font-display text-sm font-semibold text-slate-100">
              Generate Smart MCQ Quiz
            </h2>
          </div>

          <div>
            <label className="block text-xs text-slate-400 mb-1">Subject</label>
            <select
              value={subjectName}
              onChange={(e) => setSubjectName(e.target.value)}
              className="w-full px-3 py-2 rounded-lg bg-[#0A0F1E] border border-slate-800 text-xs text-slate-100"
            >
              {subjects.map((s) => (
                <option key={s.id} value={s.name}>
                  {s.name}
                </option>
              ))}
              {subjects.length === 0 && (
                <>
                  <option>Operating Systems</option>
                  <option>Database Management Systems</option>
                  <option>Data Structures &amp; Algorithms</option>
                </>
              )}
            </select>
          </div>

          <div>
            <label className="block text-xs text-slate-400 mb-1">Topic</label>
            <input
              type="text"
              required
              value={topic}
              onChange={(e) => setTopic(e.target.value)}
              placeholder="e.g., Deadlock Avoidance & Banker's Algorithm"
              className="w-full px-3 py-2 rounded-lg bg-[#0A0F1E] border border-slate-800 text-xs text-slate-100 placeholder:text-slate-600 focus:outline-none focus:border-blue-500"
            />
          </div>

          <div className="grid grid-cols-3 gap-2">
            <div>
              <label className="block text-[11px] text-slate-400 mb-1">Difficulty</label>
              <select
                value={difficulty}
                onChange={(e) => setDifficulty(e.target.value as 'easy' | 'medium' | 'hard')}
                className="w-full px-2 py-2 rounded-lg bg-[#0A0F1E] border border-slate-800 text-xs text-slate-100"
              >
                <option value="easy">Easy</option>
                <option value="medium">Medium</option>
                <option value="hard">Hard</option>
              </select>
            </div>
            <div>
              <label className="block text-[11px] text-slate-400 mb-1">Questions</label>
              <input
                type="number"
                min={3}
                max={15}
                value={questionCount}
                onChange={(e) => setQuestionCount(Number(e.target.value))}
                className="w-full px-2 py-2 rounded-lg bg-[#0A0F1E] border border-slate-800 text-xs text-slate-100 font-mono"
              />
            </div>
            <div>
              <label className="block text-[11px] text-slate-400 mb-1">Minutes</label>
              <input
                type="number"
                min={2}
                max={60}
                value={timeLimitMinutes}
                onChange={(e) => setTimeLimitMinutes(Number(e.target.value))}
                className="w-full px-2 py-2 rounded-lg bg-[#0A0F1E] border border-slate-800 text-xs text-slate-100 font-mono"
              />
            </div>
          </div>

          <button
            type="submit"
            disabled={generating}
            className="w-full inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-lg bg-blue-600 hover:bg-blue-500 text-xs font-medium text-white transition-colors disabled:opacity-60"
          >
            <Play className="w-3.5 h-3.5" />
            <span>{generating ? 'Generating MCQs...' : 'Start New Quiz'}</span>
          </button>
        </form>

        <section className="bg-[#111827] border border-slate-800/90 rounded-xl p-5 space-y-3">
          <h3 className="font-display text-sm font-semibold text-slate-100">
            Quiz History ({quizzes.length})
          </h3>
          {quizzes.length === 0 ? (
            <p className="text-xs text-slate-500">No quizzes attempted yet.</p>
          ) : (
            <div className="space-y-2 max-h-80 overflow-y-auto pr-1">
              {quizzes.map((q) => {
                const done = q.latestAttempt?.status === 'completed';
                return (
                  <div
                    key={q.id}
                    onClick={() => setActiveQuizId(q.id)}
                    className={`p-3 rounded-lg border cursor-pointer transition-colors ${
                      activeQuizId === q.id
                        ? 'bg-blue-600/15 border-blue-500/40'
                        : 'bg-[#0A0F1E] border-slate-800/80 hover:border-slate-700'
                    }`}
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <p className="text-xs font-medium text-slate-100 truncate">{q.topic}</p>
                        <p className="text-[11px] text-slate-500 mt-0.5">
                          {q.subjectName} · {q.difficulty}
                        </p>
                      </div>
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          void handleDelete(q.id);
                        }}
                        className="text-slate-500 hover:text-rose-400"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                    <div className="mt-2 flex items-center justify-between text-[11px] font-mono tabular-nums">
                      <span className="text-slate-400">{q.totalQuestions} MCQs</span>
                      {done ? (
                        <span
                          className={
                            (q.latestAttempt?.percentage ?? 0) >= 70
                              ? 'text-emerald-400'
                              : 'text-amber-400'
                          }
                        >
                          {q.latestAttempt?.score}/{q.totalQuestions} ({Math.round(q.latestAttempt?.percentage ?? 0)}%)
                        </span>
                      ) : (
                        <span className="text-blue-400">In Progress</span>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </section>
      </div>

      {/* Right: Interactive Quiz Player or Result Evaluation */}
      <div className="lg:col-span-8 bg-[#111827] border border-slate-800/90 rounded-xl p-6 min-h-[540px]">
        {error && (
          <div className="mb-4 p-3 rounded-lg bg-red-950/50 border border-red-900/70 text-xs text-red-300">
            {error}
          </div>
        )}

        {!activeQuiz ? (
          <div className="py-24 text-center space-y-3">
            <BookOpen className="w-6 h-6 text-slate-500 mx-auto" />
            <p className="text-sm font-medium text-slate-300">Select or Generate a Quiz</p>
            <p className="text-xs text-slate-500 max-w-md mx-auto">
              Quiz performance directly feeds your Adaptive Learning Engine priority rankings.
            </p>
          </div>
        ) : isInProgress ? (
          <div className="space-y-6">
            <div className="flex flex-wrap items-center justify-between gap-3 pb-4 border-b border-slate-800">
              <div>
                <p className="text-xs text-blue-400">{activeQuiz.subjectName}</p>
                <h2 className="font-display text-lg font-semibold text-slate-100">
                  {activeQuiz.topic}
                </h2>
              </div>
              <div className="flex items-center gap-3 text-xs font-mono tabular-nums">
                <span className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#0A0F1E] border border-slate-800 text-amber-300">
                  <Clock className="w-3.5 h-3.5" />
                  {formatTimer(secondsLeft)}
                </span>
                <span className="text-slate-400">
                  Q {currentIdx + 1}/{activeQuiz.questions.length}
                </span>
              </div>
            </div>

            {activeQuiz.questions[currentIdx] && (
              <div className="space-y-4">
                <p className="text-sm font-medium text-slate-100 leading-relaxed">
                  {currentIdx + 1}. {activeQuiz.questions[currentIdx].questionText}
                </p>

                <div className="space-y-2.5">
                  {activeQuiz.questions[currentIdx].optionsJson.map((opt, optIdx) => {
                    const qId = activeQuiz.questions[currentIdx].id;
                    const selected = answers[qId] === optIdx;
                    return (
                      <button
                        key={optIdx}
                        type="button"
                        onClick={() => setAnswers((prev) => ({ ...prev, [qId]: optIdx }))}
                        className={`w-full text-left p-3.5 rounded-lg border text-xs transition-colors flex items-center gap-3 ${
                          selected
                            ? 'bg-blue-600/20 border-blue-500 text-slate-100'
                            : 'bg-[#0A0F1E] border-slate-800 text-slate-300 hover:border-slate-700'
                        }`}
                      >
                        <span className="w-6 h-6 rounded border border-slate-700 flex items-center justify-center font-mono text-[11px] shrink-0">
                          {String.fromCharCode(65 + optIdx)}
                        </span>
                        <span>{opt}</span>
                      </button>
                    );
                  })}
                </div>
              </div>
            )}

            <div className="pt-4 border-t border-slate-800 flex items-center justify-between gap-3">
              <button
                type="button"
                disabled={currentIdx === 0}
                onClick={() => setCurrentIdx((i) => Math.max(0, i - 1))}
                className="px-4 py-2 rounded-lg border border-slate-700 text-xs text-slate-300 hover:bg-slate-800 disabled:opacity-40"
              >
                Previous
              </button>

              <div className="flex items-center gap-2">
                {currentIdx < activeQuiz.questions.length - 1 ? (
                  <button
                    type="button"
                    onClick={() =>
                      setCurrentIdx((i) => Math.min(activeQuiz.questions.length - 1, i + 1))
                    }
                    className="px-4 py-2 rounded-lg bg-slate-800 hover:bg-slate-700 text-xs font-medium text-white"
                  >
                    Next Question
                  </button>
                ) : (
                  <button
                    type="button"
                    disabled={submitting}
                    onClick={() => void handleSubmit()}
                    className="px-5 py-2 rounded-lg bg-blue-600 hover:bg-blue-500 text-xs font-medium text-white disabled:opacity-60"
                  >
                    {submitting ? 'Grading...' : 'Submit Quiz'}
                  </button>
                )}
              </div>
            </div>
          </div>
        ) : (
          /* Graded Review View */
          <div className="space-y-6">
            <div className="p-4 rounded-xl bg-[#0A0F1E] border border-slate-800 flex flex-wrap items-center justify-between gap-4">
              <div>
                <p className="text-xs text-blue-400">{activeQuiz.subjectName}</p>
                <h2 className="font-display text-lg font-semibold text-slate-100">
                  {activeQuiz.topic}
                </h2>
              </div>
              <div className="text-right font-mono tabular-nums">
                <p className="text-2xl font-bold text-slate-50">
                  {Math.round(activeQuiz.latestAttempt?.percentage ?? 0)}%
                </p>
                <p className="text-xs text-slate-400">
                  Score: {activeQuiz.latestAttempt?.score}/{activeQuiz.totalQuestions} ·{' '}
                  {activeQuiz.latestAttempt?.timeTakenSeconds ?? 0}s
                </p>
              </div>
            </div>

            <div className="space-y-4">
              {activeQuiz.questions.map((q, idx) => {
                const resp = activeQuiz.responses.find((r) => r.questionId === q.id);
                const selectedIdx = resp?.selectedIndex ?? -1;
                const isCorrect = resp?.isCorrect ?? false;
                return (
                  <div
                    key={q.id}
                    className="p-4 rounded-xl bg-[#0A0F1E] border border-slate-800 space-y-2.5"
                  >
                    <div className="flex items-start justify-between gap-3">
                      <p className="text-xs font-semibold text-slate-100 leading-relaxed">
                        {idx + 1}. {q.questionText}
                      </p>
                      {isCorrect ? (
                        <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0" />
                      ) : (
                        <XCircle className="w-4 h-4 text-rose-400 shrink-0" />
                      )}
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 text-xs">
                      {q.optionsJson.map((opt, oIdx) => {
                        const isRight = oIdx === q.correctIndex;
                        const isChosen = oIdx === selectedIdx;
                        return (
                          <div
                            key={oIdx}
                            className={`px-3 py-2 rounded-lg border ${
                              isRight
                                ? 'bg-emerald-500/15 border-emerald-500/40 text-emerald-200'
                                : isChosen
                                ? 'bg-rose-500/15 border-rose-500/40 text-rose-200'
                                : 'bg-[#111827] border-slate-800/80 text-slate-400'
                            }`}
                          >
                            {String.fromCharCode(65 + oIdx)}. {opt}
                          </div>
                        );
                      })}
                    </div>

                    <p className="text-[11px] text-slate-400 leading-relaxed pt-1">
                      <span className="text-blue-400 font-medium">Explanation:</span>{' '}
                      {q.explanation}
                    </p>
                  </div>
                );
              })}
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
