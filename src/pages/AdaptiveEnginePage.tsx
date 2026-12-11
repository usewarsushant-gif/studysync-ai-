import React, { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { AlertCircle, BrainCircuit, CalendarDays, Target } from 'lucide-react';
import {
  Bar,
  BarChart,
  CartesianGrid,
  Legend,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { apiClient } from '../services/apiClient';
import type { AdaptiveAnalysisResult } from '../types';

export function AdaptiveEnginePage() {
  const [data, setData] = useState<AdaptiveAnalysisResult | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    apiClient
      .getAdaptiveAnalysis()
      .then(setData)
      .catch((err) => setError(err instanceof Error ? err.message : 'Failed to load adaptive analysis.'))
      .finally(() => setLoading(false));
  }, []);

  if (loading) {
    return (
      <div className="space-y-5 animate-pulse">
        <div className="h-28 rounded-xl bg-[#111827] border border-slate-800" />
        <div className="h-80 rounded-xl bg-[#111827] border border-slate-800" />
      </div>
    );
  }

  if (error || !data) {
    return (
      <div className="p-4 rounded-xl bg-red-950/40 border border-red-900/70 text-xs text-red-300 flex items-center gap-2">
        <AlertCircle className="w-4 h-4" />
        <span>{error ?? 'No adaptive data available.'}</span>
      </div>
    );
  }

  const chartData = data.subjectRankings.map((s) => ({
    subject: s.subjectCode,
    'Quiz Deficit (50%)': s.scoreBreakdown.quizDeficitContribution,
    'Difficulty (25%)': s.scoreBreakdown.difficultyContribution,
    'Pending Load (15%)': s.scoreBreakdown.taskLoadContribution,
    'Exam Urgency (10%)': s.scoreBreakdown.examUrgencyContribution,
  }));

  return (
    <div className="space-y-6">
      {/* Transparent Formula Banner */}
      <section className="bg-[#111827] border border-slate-800/90 rounded-xl p-6 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div className="flex items-center gap-2.5">
            <BrainCircuit className="w-5 h-5 text-violet-400" />
            <div>
              <h2 className="font-display text-lg font-semibold text-slate-100">
                Explainable Adaptive Learning Engine
              </h2>
              <p className="text-xs text-slate-400">
                Deterministic multi-factor priority scoring + statistical Z-score benchmarking across enrolled subjects
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2">
            <Link
              to="/quizzes"
              className="px-3.5 py-2 rounded-lg bg-[#0A0F1E] hover:bg-slate-800 border border-slate-700 text-xs font-medium text-slate-200"
            >
              Take Diagnostic Quiz
            </Link>
            <Link
              to="/planner"
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-blue-600 hover:bg-blue-500 text-xs font-medium text-white"
            >
              <CalendarDays className="w-3.5 h-3.5" />
              <span>Generate Adaptive Plan</span>
            </Link>
          </div>
        </div>

        <div className="p-3.5 rounded-lg bg-[#0A0F1E] border border-slate-800 font-mono text-xs text-blue-300 overflow-x-auto">
          {data.formula}
        </div>
      </section>

      {/* Stacked Contribution Chart */}
      <section className="bg-[#111827] border border-slate-800/90 rounded-xl p-5">
        <div className="flex items-center justify-between mb-4">
          <div>
            <h3 className="font-display text-sm font-semibold text-slate-100">
              Priority Score Factor Decomposition
            </h3>
            <p className="text-xs text-slate-400">
              Higher total score indicates greater urgency for study allocation
            </p>
          </div>
          <span className="text-xs text-slate-400 font-mono tabular-nums">
            Mean Quiz Accuracy: {data.overallMeanScore}%
          </span>
        </div>

        <div className="h-72">
          <ResponsiveContainer width="100%" height="100%">
            <BarChart data={chartData}>
              <CartesianGrid strokeDasharray="3 3" stroke="#1E293B" vertical={false} />
              <XAxis dataKey="subject" stroke="#64748B" fontSize={11} />
              <YAxis stroke="#64748B" fontSize={11} domain={[0, 100]} />
              <Tooltip
                contentStyle={{
                  backgroundColor: '#0D152B',
                  borderColor: '#334155',
                  borderRadius: 8,
                  fontSize: 12,
                }}
              />
              <Legend wrapperStyle={{ fontSize: 11 }} />
              <Bar dataKey="Quiz Deficit (50%)" stackId="a" fill="#2563EB" />
              <Bar dataKey="Difficulty (25%)" stackId="a" fill="#7C3AED" />
              <Bar dataKey="Pending Load (15%)" stackId="a" fill="#F59E0B" />
              <Bar dataKey="Exam Urgency (10%)" stackId="a" fill="#EF4444" />
            </BarChart>
          </ResponsiveContainer>
        </div>
      </section>

      {/* Priority Ranking Table */}
      <section className="bg-[#111827] border border-slate-800/90 rounded-xl overflow-hidden">
        <div className="px-5 py-4 border-b border-slate-800">
          <h3 className="font-display text-sm font-semibold text-slate-100">
            Subject Adaptive Priority Matrix
          </h3>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="bg-[#0D152B] text-slate-400 border-b border-slate-800">
              <tr>
                <th className="py-3 px-4 font-medium">Rank</th>
                <th className="py-3 px-4 font-medium">Subject</th>
                <th className="py-3 px-4 font-medium">Avg Quiz</th>
                <th className="py-3 px-4 font-medium">Z-Score</th>
                <th className="py-3 px-4 font-medium">Pending Tasks</th>
                <th className="py-3 px-4 font-medium">Exam</th>
                <th className="py-3 px-4 font-medium">Priority Score</th>
                <th className="py-3 px-4 font-medium">Status Tier</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-800/80">
              {data.subjectRankings.map((s) => (
                <tr key={s.subjectId} className="hover:bg-slate-800/30">
                  <td className="py-3 px-4 font-mono tabular-nums text-slate-300">
                    #{s.priorityRank}
                  </td>
                  <td className="py-3 px-4">
                    <p className="font-medium text-slate-100">{s.subjectName}</p>
                    <p className="text-[11px] text-slate-500 capitalize">
                      {s.subjectCode} · {s.difficulty}
                    </p>
                  </td>
                  <td className="py-3 px-4 font-mono tabular-nums text-slate-200">
                    {s.avgQuizScore}%{' '}
                    <span className="text-slate-500">({s.quizAttemptsCount})</span>
                  </td>
                  <td
                    className={`py-3 px-4 font-mono tabular-nums ${
                      s.zScore < 0 ? 'text-rose-400' : 'text-emerald-400'
                    }`}
                  >
                    {s.zScore >= 0 ? `+${s.zScore}` : s.zScore}
                  </td>
                  <td className="py-3 px-4 font-mono tabular-nums text-slate-300">
                    {s.pendingTasks}
                  </td>
                  <td className="py-3 px-4 font-mono tabular-nums text-slate-400">
                    {s.daysToExam === null ? 'TBD' : `${s.daysToExam}d`}
                  </td>
                  <td className="py-3 px-4 font-mono tabular-nums font-semibold text-blue-400">
                    {s.priorityScore}
                  </td>
                  <td className="py-3 px-4">
                    <span
                      className={`inline-block px-2 py-0.5 rounded text-[11px] font-medium ${
                        s.tier === 'Critical Focus'
                          ? 'bg-rose-500/15 text-rose-300'
                          : s.tier === 'Needs Practice'
                          ? 'bg-amber-500/15 text-amber-300'
                          : 'bg-emerald-500/15 text-emerald-300'
                      }`}
                    >
                      {s.tier}
                    </span>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      {/* Weak Topics & Revision Suggestions */}
      <section className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <div className="bg-[#111827] border border-slate-800/90 rounded-xl p-5 space-y-3">
          <div className="flex items-center gap-2">
            <Target className="w-4 h-4 text-rose-400" />
            <h3 className="font-display text-sm font-semibold text-slate-100">
              Detected Weak Topics (&lt; 70% Accuracy)
            </h3>
          </div>
          {data.weakTopics.length === 0 ? (
            <p className="text-xs text-slate-500">
              No weak topics below 70% detected across completed quizzes.
            </p>
          ) : (
            <div className="divide-y divide-slate-800/80">
              {data.weakTopics.map((wt, i) => (
                <div key={i} className="py-2.5 flex items-center justify-between text-xs">
                  <div>
                    <p className="font-medium text-slate-200">{wt.topic}</p>
                    <p className="text-[11px] text-slate-500">{wt.subjectName}</p>
                  </div>
                  <span className="font-mono tabular-nums text-rose-400 font-semibold">
                    {wt.percentage}%
                  </span>
                </div>
              ))}
            </div>
          )}
        </div>

        <div className="bg-[#111827] border border-slate-800/90 rounded-xl p-5 space-y-3">
          <h3 className="font-display text-sm font-semibold text-slate-100">
            Actionable Revision Recommendations
          </h3>
          <ul className="space-y-2.5 text-xs text-slate-300 leading-relaxed">
            {data.recommendations.map((rec, i) => (
              <li key={i} className="p-3 rounded-lg bg-[#0A0F1E] border border-slate-800">
                {rec}
              </li>
            ))}
            {data.revisionSuggestions.map((sug, i) => (
              <li key={`s-${i}`} className="p-3 rounded-lg bg-[#0A0F1E] border border-slate-800 text-slate-400">
                {sug}
              </li>
            ))}
          </ul>
        </div>
      </section>
    </div>
  );
}
