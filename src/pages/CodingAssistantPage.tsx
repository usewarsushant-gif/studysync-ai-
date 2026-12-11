import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  AlertCircle,
  Check,
  CheckCircle2,
  Code2,
  Copy,
  Lightbulb,
  Loader2,
  Sparkles,
  Terminal,
  Trash2,
} from 'lucide-react';
import { apiClient } from '../services/apiClient';
import type {
  CodingLanguage,
  CodingMode,
  CodingQuestionItem,
  CodingSessionItem,
} from '../types';

const LANGUAGES: Array<{ value: CodingLanguage; label: string; starter: string }> = [
  {
    value: 'python',
    label: 'Python',
    starter: `def binary_search(arr, target):\n    low, high = 0, len(arr) - 1\n    while low <= high:\n        mid = (low + high) // 2\n        if arr[mid] == target:\n            return mid\n        elif arr[mid] < target:\n            low = mid + 1\n        else:\n            high = mid - 1\n    return -1`,
  },
  {
    value: 'c',
    label: 'C',
    starter: `#include <stdio.h>\nint sumArray(int arr[], int n) {\n    int sum = 0;\n    for (int i = 0; i <= n; i++) { // bug: off-by-one\n        sum += arr[i];\n    }\n    return sum;\n}`,
  },
  {
    value: 'cpp',
    label: 'C++',
    starter: `#include <vector>\nusing namespace std;\nint maxSubArray(vector<int>& nums) {\n    int cur = nums[0], best = nums[0];\n    for (size_t i = 1; i < nums.size(); ++i) {\n        cur = max(nums[i], cur + nums[i]);\n        best = max(best, cur);\n    }\n    return best;\n}`,
  },
  {
    value: 'java',
    label: 'Java',
    starter: `public class Solution {\n    public static int fib(int n) {\n        if (n <= 1) return n;\n        return fib(n - 1) + fib(n - 2);\n    }\n}`,
  },
  {
    value: 'javascript',
    label: 'JavaScript',
    starter: `function twoSum(nums, target) {\n  const map = new Map();\n  for (let i = 0; i < nums.length; i++) {\n    const need = target - nums[i];\n    if (map.has(need)) return [map.get(need), i];\n    map.set(nums[i], i);\n  }\n  return [];\n}`,
  },
];

const MODES: Array<{ value: CodingMode; label: string; hint: string }> = [
  { value: 'explain', label: 'Explain Code', hint: 'Line-by-line logic & complexity breakdown' },
  { value: 'debug', label: 'Debug & Fix', hint: 'Detect edge cases, bugs & corrected code' },
  { value: 'optimize', label: 'Optimize', hint: 'Improve time & space complexity' },
  { value: 'concept', label: 'Concept Guide', hint: 'Learn a programming or DSA concept' },
];

function CodeBlock({
  code,
  language,
}: {
  code: string;
  language: string;
}) {
  const [copied, setCopied] = useState(false);

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(code);
      setCopied(true);
      setTimeout(() => setCopied(false), 1800);
    } catch {
      setCopied(false);
    }
  };

  const lines = code.split('\n');

  return (
    <div className="rounded-lg bg-[#0A0F1E] border border-slate-800 overflow-hidden">
      <div className="px-3 py-2 border-b border-slate-800 flex items-center justify-between text-[11px] text-slate-400">
        <span className="font-mono uppercase tracking-wider">{language}</span>
        <button
          type="button"
          onClick={() => void handleCopy()}
          className="inline-flex items-center gap-1.5 px-2 py-1 rounded bg-slate-800/80 hover:bg-slate-700 text-slate-200 transition-colors whitespace-nowrap"
        >
          {copied ? <Check className="w-3 h-3 text-emerald-400" /> : <Copy className="w-3 h-3" />}
          <span>{copied ? 'Copied' : 'Copy Code'}</span>
        </button>
      </div>
      <pre className="p-3 overflow-x-auto text-xs font-mono leading-relaxed text-slate-200">
        {lines.map((line, idx) => (
          <div key={idx} className="flex gap-3">
            <span className="select-none text-slate-600 w-6 text-right shrink-0 tabular-nums">
              {idx + 1}
            </span>
            <span className="whitespace-pre">{line || ' '}</span>
          </div>
        ))}
      </pre>
    </div>
  );
}

export function CodingAssistantPage() {
  const [tab, setTab] = useState<'assistant' | 'practice'>('assistant');
  const [sessions, setSessions] = useState<CodingSessionItem[]>([]);
  const [questions, setQuestions] = useState<CodingQuestionItem[]>([]);
  const [activeSession, setActiveSession] = useState<CodingSessionItem | null>(null);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // Code analyzer state
  const [language, setLanguage] = useState<CodingLanguage>('python');
  const [mode, setMode] = useState<CodingMode>('explain');
  const [title, setTitle] = useState('');
  const [codeSnippet, setCodeSnippet] = useState(LANGUAGES[0].starter);
  const [prompt, setPrompt] = useState('');
  const [copiedEditor, setCopiedEditor] = useState(false);

  // Practice problem generator state
  const [practiceLang, setPracticeLang] = useState<CodingLanguage>('cpp');
  const [practiceTopic, setPracticeTopic] = useState('Sliding Window & Two Pointers');
  const [practiceDiff, setPracticeDiff] = useState<'easy' | 'medium' | 'hard'>('medium');
  const [revealedHints, setRevealedHints] = useState<Record<number, boolean>>({});
  const [revealedSolutions, setRevealedSolutions] = useState<Record<number, boolean>>({});

  const loadData = useCallback(async () => {
    setLoading(true);
    try {
      const res = await apiClient.getCodingOverview();
      setSessions(res.sessions);
      setQuestions(res.questions);
      if (res.sessions.length > 0 && !activeSession) {
        setActiveSession(res.sessions[0]);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load coding assistant.');
    } finally {
      setLoading(false);
    }
  }, [activeSession]);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  const handleLanguageChange = (nextLang: CodingLanguage) => {
    setLanguage(nextLang);
    const preset = LANGUAGES.find((l) => l.value === nextLang);
    if (preset && (!codeSnippet.trim() || LANGUAGES.some((l) => l.starter === codeSnippet))) {
      setCodeSnippet(preset.starter);
    }
  };

  const handleAnalyze = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!codeSnippet.trim() && !prompt.trim()) return;
    setBusy(true);
    setError(null);
    try {
      const res = await apiClient.analyzeCode({
        language,
        mode,
        title: title.trim() || undefined,
        codeSnippet,
        prompt: prompt.trim() || undefined,
      });
      setSessions((prev) => [res.session, ...prev]);
      setActiveSession(res.session);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Coding analysis failed.');
    } finally {
      setBusy(false);
    }
  };

  const handleGeneratePractice = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!practiceTopic.trim()) return;
    setBusy(true);
    setError(null);
    try {
      const res = await apiClient.generateCodingPractice({
        language: practiceLang,
        topic: practiceTopic.trim(),
        difficulty: practiceDiff,
      });
      setQuestions((prev) => [res.question, ...prev]);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to generate coding challenge.');
    } finally {
      setBusy(false);
    }
  };

  const handleToggleComplete = async (id: number) => {
    try {
      const res = await apiClient.toggleCodingPracticeComplete(id);
      setQuestions((prev) => prev.map((q) => (q.id === id ? res.question : q)));
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to update practice status.');
    }
  };

  const handleDeleteSession = async (id: number) => {
    await apiClient.deleteCodingSession(id);
    setSessions((prev) => prev.filter((s) => s.id !== id));
    if (activeSession?.id === id) setActiveSession(null);
  };

  const handleDeleteQuestion = async (id: number) => {
    await apiClient.deleteCodingPractice(id);
    setQuestions((prev) => prev.filter((q) => q.id !== id));
  };

  const lineCount = useMemo(() => codeSnippet.split('\n').length, [codeSnippet]);

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-4">
        <div>
          <h2 className="font-display text-xl font-semibold text-slate-100">
            AI Coding Assistant &amp; Practice Lab
          </h2>
          <p className="text-xs text-slate-400 mt-1">
            Static AI mentoring for C, C++, Python, Java &amp; JavaScript — explanations, bug diagnosis, optimization, and interview challenges. No arbitrary code runs on the server.
          </p>
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => setTab('assistant')}
            className={`px-3.5 py-2 rounded-lg text-xs font-medium whitespace-nowrap border transition-colors ${
              tab === 'assistant'
                ? 'bg-blue-600/15 text-blue-400 border-blue-500/30'
                : 'bg-[#111827] text-slate-400 border-slate-800 hover:text-slate-200'
            }`}
          >
            Code Workbench ({sessions.length})
          </button>
          <button
            type="button"
            onClick={() => setTab('practice')}
            className={`px-3.5 py-2 rounded-lg text-xs font-medium whitespace-nowrap border transition-colors ${
              tab === 'practice'
                ? 'bg-blue-600/15 text-blue-400 border-blue-500/30'
                : 'bg-[#111827] text-slate-400 border-slate-800 hover:text-slate-200'
            }`}
          >
            Practice Problems ({questions.filter((q) => q.completed).length}/{questions.length})
          </button>
        </div>
      </div>

      {error && (
        <div className="p-3.5 rounded-xl bg-rose-950/30 border border-rose-800/70 text-xs text-rose-300 flex items-center gap-2">
          <AlertCircle className="w-4 h-4 shrink-0" />
          <span>{error}</span>
        </div>
      )}

      {tab === 'assistant' ? (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
          {/* Code Editor & Controls */}
          <form
            onSubmit={handleAnalyze}
            className="lg:col-span-6 bg-[#111827] border border-slate-800/90 rounded-xl p-5 space-y-4"
          >
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <Code2 className="w-4 h-4 text-blue-400" />
                <h3 className="text-sm font-semibold text-slate-100">Source Editor</h3>
              </div>
              <div className="flex items-center gap-2">
                <select
                  value={language}
                  onChange={(e) => handleLanguageChange(e.target.value as CodingLanguage)}
                  aria-label="Programming language"
                  className="px-2.5 py-1.5 rounded-lg bg-[#0A0F1E] border border-slate-700 text-xs text-slate-100"
                >
                  {LANGUAGES.map((l) => (
                    <option key={l.value} value={l.value}>
                      {l.label}
                    </option>
                  ))}
                </select>
                <button
                  type="button"
                  onClick={async () => {
                    await navigator.clipboard.writeText(codeSnippet);
                    setCopiedEditor(true);
                    setTimeout(() => setCopiedEditor(false), 1500);
                  }}
                  className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg bg-[#0A0F1E] border border-slate-700 text-xs text-slate-300 hover:text-white whitespace-nowrap"
                >
                  {copiedEditor ? (
                    <Check className="w-3.5 h-3.5 text-emerald-400" />
                  ) : (
                    <Copy className="w-3.5 h-3.5" />
                  )}
                  <span>{copiedEditor ? 'Copied' : 'Copy'}</span>
                </button>
              </div>
            </div>

            {/* Mode Selector */}
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
              {MODES.map((m) => (
                <button
                  key={m.value}
                  type="button"
                  onClick={() => setMode(m.value)}
                  className={`px-2.5 py-2 rounded-lg text-left border transition-colors ${
                    mode === m.value
                      ? 'bg-blue-600/15 border-blue-500/40 text-blue-300'
                      : 'bg-[#0A0F1E] border-slate-800 text-slate-400 hover:text-slate-200'
                  }`}
                >
                  <p className="text-xs font-medium whitespace-nowrap">{m.label}</p>
                </button>
              ))}
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <input
                type="text"
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                placeholder="Session title (optional)"
                className="px-3 py-2 rounded-lg bg-[#0A0F1E] border border-slate-800 text-xs text-slate-100 focus:outline-none focus:border-blue-500"
              />
              <input
                type="text"
                value={prompt}
                onChange={(e) => setPrompt(e.target.value)}
                placeholder="Question, error log, or concept..."
                className="px-3 py-2 rounded-lg bg-[#0A0F1E] border border-slate-800 text-xs text-slate-100 focus:outline-none focus:border-blue-500"
              />
            </div>

            <div>
              <div className="flex items-center justify-between text-[11px] text-slate-500 mb-1.5">
                <span>Paste or edit code ({lineCount} lines)</span>
                <span>Static inspection · Safe sandbox policy</span>
              </div>
              <textarea
                rows={12}
                value={codeSnippet}
                onChange={(e) => setCodeSnippet(e.target.value)}
                spellCheck={false}
                placeholder="Paste C, C++, Python, Java, or JavaScript code here..."
                className="w-full p-3 rounded-lg bg-[#0A0F1E] border border-slate-800 font-mono text-xs leading-relaxed text-slate-100 focus:outline-none focus:border-blue-500"
              />
            </div>

            <button
              type="submit"
              disabled={busy}
              className="w-full py-2.5 rounded-lg bg-blue-600 hover:bg-blue-500 disabled:opacity-50 text-xs font-medium text-white inline-flex items-center justify-center gap-2 transition-colors"
            >
              {busy ? <Loader2 className="w-4 h-4 animate-spin" /> : <Sparkles className="w-4 h-4" />}
              <span>
                {busy
                  ? 'Analyzing Code with Gemini...'
                  : `Run ${MODES.find((m) => m.value === mode)?.label ?? 'Analysis'}`}
              </span>
            </button>
          </form>

          {/* AI Analysis Output & Saved Sessions */}
          <div className="lg:col-span-6 space-y-4">
            {activeSession ? (
              <div className="bg-[#111827] border border-slate-800/90 rounded-xl p-5 space-y-4">
                <div className="flex items-start justify-between gap-3 border-b border-slate-800 pb-3">
                  <div>
                    <p className="text-[11px] font-mono uppercase tracking-wider text-blue-400">
                      {activeSession.language} · {activeSession.mode}
                    </p>
                    <h3 className="text-sm font-semibold text-slate-100 mt-0.5">
                      {activeSession.title}
                    </h3>
                  </div>
                  <span className="text-[11px] text-slate-500 font-mono tabular-nums whitespace-nowrap">
                    {new Date(activeSession.createdAt).toLocaleDateString()}
                  </span>
                </div>

                <div>
                  <h4 className="text-xs font-semibold text-slate-200 mb-1">Summary</h4>
                  <p className="text-xs text-slate-300 leading-relaxed">
                    {activeSession.aiResponseJson.summary}
                  </p>
                </div>

                <div>
                  <h4 className="text-xs font-semibold text-slate-200 mb-1">
                    Detailed Explanation
                  </h4>
                  <p className="text-xs text-slate-300 leading-relaxed whitespace-pre-line">
                    {activeSession.aiResponseJson.explanation}
                  </p>
                </div>

                {activeSession.aiResponseJson.issues?.length > 0 && (
                  <div>
                    <h4 className="text-xs font-semibold text-amber-300 mb-1.5">
                      Detected Bugs &amp; Edge Cases
                    </h4>
                    <ul className="space-y-1 text-xs text-slate-300 list-disc pl-4">
                      {activeSession.aiResponseJson.issues.map((issue, idx) => (
                        <li key={idx}>{issue}</li>
                      ))}
                    </ul>
                  </div>
                )}

                {activeSession.aiResponseJson.complexity && (
                  <p className="text-xs text-slate-300 bg-[#0A0F1E] border border-slate-800 rounded-lg px-3 py-2">
                    <span className="text-violet-400 font-semibold">Complexity: </span>
                    {activeSession.aiResponseJson.complexity}
                  </p>
                )}

                {activeSession.aiResponseJson.stepByStep?.length > 0 && (
                  <div>
                    <h4 className="text-xs font-semibold text-slate-200 mb-1.5">
                      Step-by-Step Walkthrough
                    </h4>
                    <ol className="space-y-1 text-xs text-slate-300 list-decimal pl-4">
                      {activeSession.aiResponseJson.stepByStep.map((step, idx) => (
                        <li key={idx}>{step}</li>
                      ))}
                    </ol>
                  </div>
                )}

                {activeSession.aiResponseJson.optimizedCode && (
                  <div>
                    <h4 className="text-xs font-semibold text-emerald-300 mb-1.5">
                      Improved / Reference Code
                    </h4>
                    <CodeBlock
                      code={activeSession.aiResponseJson.optimizedCode}
                      language={activeSession.language}
                    />
                  </div>
                )}
              </div>
            ) : (
              <div className="bg-[#111827] border border-slate-800/90 rounded-xl p-8 text-center text-xs text-slate-400">
                <Terminal className="w-8 h-8 text-slate-600 mx-auto mb-2" />
                <p>Select a mode, paste code or ask a concept question, and run static AI analysis.</p>
              </div>
            )}

            {/* Recent Coding Sessions */}
            <div className="bg-[#111827] border border-slate-800/90 rounded-xl p-4">
              <h3 className="text-xs font-semibold uppercase tracking-wider text-slate-400 mb-3">
                Saved Sessions
              </h3>
              {loading ? (
                <p className="text-xs text-slate-500">Loading history...</p>
              ) : sessions.length === 0 ? (
                <p className="text-xs text-slate-500">No coding sessions saved yet.</p>
              ) : (
                <div className="divide-y divide-slate-800/80 max-h-60 overflow-y-auto">
                  {sessions.map((s) => (
                    <div
                      key={s.id}
                      className="py-2.5 flex items-center justify-between gap-2 text-xs"
                    >
                      <button
                        type="button"
                        onClick={() => setActiveSession(s)}
                        className="text-left min-w-0 flex-1 hover:text-blue-400 transition-colors"
                      >
                        <p className="font-medium text-slate-200 truncate">{s.title}</p>
                        <p className="text-[11px] text-slate-500 uppercase">
                          {s.language} · {s.mode}
                        </p>
                      </button>
                      <button
                        type="button"
                        onClick={() => void handleDeleteSession(s.id)}
                        aria-label={`Delete ${s.title}`}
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
        </div>
      ) : (
        <div className="space-y-6">
          {/* Practice Problem Generator */}
          <form
            onSubmit={handleGeneratePractice}
            className="bg-[#111827] border border-slate-800/90 rounded-xl p-5 grid grid-cols-1 md:grid-cols-12 gap-3 items-end"
          >
            <div className="md:col-span-3">
              <label className="block text-xs text-slate-400 mb-1">Language</label>
              <select
                value={practiceLang}
                onChange={(e) => setPracticeLang(e.target.value as CodingLanguage)}
                className="w-full px-3 py-2 rounded-lg bg-[#0A0F1E] border border-slate-800 text-xs text-slate-100"
              >
                {LANGUAGES.map((l) => (
                  <option key={l.value} value={l.value}>
                    {l.label}
                  </option>
                ))}
              </select>
            </div>
            <div className="md:col-span-5">
              <label className="block text-xs text-slate-400 mb-1">Topic or Algorithm</label>
              <input
                type="text"
                required
                value={practiceTopic}
                onChange={(e) => setPracticeTopic(e.target.value)}
                placeholder="e.g., Dynamic Programming, Linked Lists, Trees"
                className="w-full px-3 py-2 rounded-lg bg-[#0A0F1E] border border-slate-800 text-xs text-slate-100"
              />
            </div>
            <div className="md:col-span-2">
              <label className="block text-xs text-slate-400 mb-1">Difficulty</label>
              <select
                value={practiceDiff}
                onChange={(e) => setPracticeDiff(e.target.value as 'easy' | 'medium' | 'hard')}
                className="w-full px-3 py-2 rounded-lg bg-[#0A0F1E] border border-slate-800 text-xs text-slate-100"
              >
                <option value="easy">Easy</option>
                <option value="medium">Medium</option>
                <option value="hard">Hard</option>
              </select>
            </div>
            <div className="md:col-span-2">
              <button
                type="submit"
                disabled={busy}
                className="w-full py-2 px-3 rounded-lg bg-blue-600 hover:bg-blue-500 disabled:opacity-50 text-xs font-medium text-white inline-flex items-center justify-center gap-1.5 whitespace-nowrap"
              >
                {busy ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Sparkles className="w-3.5 h-3.5" />}
                <span>Generate</span>
              </button>
            </div>
          </form>

          {/* Practice Question List */}
          <div className="space-y-4">
            {questions.map((q) => {
              const showHint = Boolean(revealedHints[q.id]);
              const showSol = Boolean(revealedSolutions[q.id]);
              return (
                <div
                  key={q.id}
                  className="bg-[#111827] border border-slate-800/90 rounded-xl p-5 space-y-3"
                >
                  <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                    <div>
                      <p className="text-[11px] font-mono uppercase text-blue-400">
                        {q.language} · {q.difficulty} · {q.topic}
                      </p>
                      <h3 className="text-sm font-semibold text-slate-100 mt-0.5">{q.title}</h3>
                    </div>
                    <div className="flex items-center gap-2 shrink-0">
                      <button
                        type="button"
                        onClick={() => void handleToggleComplete(q.id)}
                        className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium border whitespace-nowrap ${
                          q.completed
                            ? 'bg-emerald-950/30 border-emerald-700/60 text-emerald-300'
                            : 'bg-[#0A0F1E] border-slate-700 text-slate-300 hover:border-blue-500/50'
                        }`}
                      >
                        <CheckCircle2 className="w-3.5 h-3.5" />
                        <span>{q.completed ? 'Solved (+30 pts)' : 'Mark Solved'}</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => void handleDeleteQuestion(q.id)}
                        aria-label={`Delete ${q.title}`}
                        className="p-1.5 rounded-lg text-slate-500 hover:text-rose-400 hover:bg-slate-800"
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    </div>
                  </div>

                  <p className="text-xs text-slate-300 leading-relaxed whitespace-pre-line">
                    {q.problemStatement}
                  </p>

                  {q.constraintsText && (
                    <p className="text-[11px] text-slate-400 font-mono">
                      Constraints: {q.constraintsText}
                    </p>
                  )}

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs font-mono">
                    <div className="p-3 rounded-lg bg-[#0A0F1E] border border-slate-800">
                      <span className="text-[10px] uppercase text-slate-500 block mb-1">
                        Sample Input
                      </span>
                      <span className="text-slate-200 whitespace-pre-wrap">{q.sampleInput}</span>
                    </div>
                    <div className="p-3 rounded-lg bg-[#0A0F1E] border border-slate-800">
                      <span className="text-[10px] uppercase text-slate-500 block mb-1">
                        Sample Output
                      </span>
                      <span className="text-slate-200 whitespace-pre-wrap">{q.sampleOutput}</span>
                    </div>
                  </div>

                  <div className="flex flex-wrap gap-2 pt-1">
                    <button
                      type="button"
                      onClick={() =>
                        setRevealedHints((prev) => ({ ...prev, [q.id]: !prev[q.id] }))
                      }
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#0A0F1E] border border-slate-800 text-xs text-amber-300 hover:border-amber-500/40"
                    >
                      <Lightbulb className="w-3.5 h-3.5" />
                      <span>{showHint ? 'Hide Hint' : 'Show Hint'}</span>
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        setRevealedSolutions((prev) => ({ ...prev, [q.id]: !prev[q.id] }))
                      }
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#0A0F1E] border border-slate-800 text-xs text-blue-400 hover:border-blue-500/40"
                    >
                      <Code2 className="w-3.5 h-3.5" />
                      <span>{showSol ? 'Hide Solution' : 'Reveal Step-by-Step Solution'}</span>
                    </button>
                  </div>

                  {showHint && (
                    <p className="text-xs text-amber-200/90 bg-amber-950/20 border border-amber-800/40 rounded-lg p-3">
                      {q.hint}
                    </p>
                  )}

                  {showSol && (
                    <div className="space-y-3 pt-1">
                      <p className="text-xs text-slate-300 leading-relaxed whitespace-pre-line">
                        {q.stepByStepExplanation}
                      </p>
                      <CodeBlock code={q.solutionCode} language={q.language} />
                    </div>
                  )}
                </div>
              );
            })}

            {questions.length === 0 && (
              <div className="bg-[#111827] border border-slate-800/90 rounded-xl p-8 text-center text-xs text-slate-400">
                No coding practice problems generated yet. Pick a topic above to create one with step-by-step explanations.
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
