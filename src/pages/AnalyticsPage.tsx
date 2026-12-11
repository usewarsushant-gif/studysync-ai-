import React, { useCallback, useEffect, useState } from 'react';
import { Clock, Plus } from 'lucide-react';
import {
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  Line,
  LineChart,
  Pie,
  PieChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { useAuth } from '../context/AuthContext';
import { apiClient } from '../services/apiClient';
import type { AnalyticsOverview } from '../types';

export function AnalyticsPage() {
  const { subjects } = useAuth();
  const [data, setData] = useState<AnalyticsOverview | null>(null);
  const [subjectName, setSubjectName] = useState('Operating Systems');
  const [hours, setHours] = useState(1.5);
  const [notes, setNotes] = useState('');
  const [logging, setLogging] = useState(false);

  const loadAnalytics = useCallback(async () => {
    const res = await apiClient.getAnalyticsOverview();
    setData(res);
  }, []);

  useEffect(() => {
    void loadAnalytics();
  }, [loadAnalytics]);

  const handleLogStudy = async (e: React.FormEvent) => {
    e.preventDefault();
    setLogging(true);
    try {
      await apiClient.logStudyHours({ subjectName, hours, notes });
      setNotes('');
      await loadAnalytics();
    } finally {
      setLogging(false);
    }
  };

  const pieColors = ['#10B981', '#F59E0B'];

  return (
    <div className="space-y-6">
      {/* Study Session Logger */}
      <form
        onSubmit={handleLogStudy}
        className="bg-[#111827] border border-slate-800/90 rounded-xl p-5 grid grid-cols-1 sm:grid-cols-12 gap-3 items-end"
      >
        <div className="sm:col-span-3">
          <label className="block text-xs text-slate-400 mb-1">Log Study Subject</label>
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
          </select>
        </div>
        <div className="sm:col-span-2">
          <label className="block text-xs text-slate-400 mb-1">Hours</label>
          <input
            type="number"
            min={0.25}
            max={16}
            step={0.25}
            value={hours}
            onChange={(e) => setHours(Number(e.target.value))}
            className="w-full px-3 py-2 rounded-lg bg-[#0A0F1E] border border-slate-800 text-xs text-slate-100 font-mono"
          />
        </div>
        <div className="sm:col-span-5">
          <label className="block text-xs text-slate-400 mb-1">Session Notes</label>
          <input
            type="text"
            value={notes}
            onChange={(e) => setNotes(e.target.value)}
            placeholder="e.g., Solved 15 scheduling & paging numericals"
            className="w-full px-3 py-2 rounded-lg bg-[#0A0F1E] border border-slate-800 text-xs text-slate-100"
          />
        </div>
        <div className="sm:col-span-2">
          <button
            type="submit"
            disabled={logging}
            className="w-full inline-flex items-center justify-center gap-1.5 px-4 py-2 rounded-lg bg-blue-600 hover:bg-blue-500 text-xs font-medium text-white disabled:opacity-60"
          >
            <Plus className="w-3.5 h-3.5" />
            <span>{logging ? 'Saving...' : 'Log Hours'}</span>
          </button>
        </div>
      </form>

      {/* Charts Grid */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <section className="bg-[#111827] border border-slate-800/90 rounded-xl p-5">
          <div className="flex items-center justify-between mb-4">
            <h3 className="font-display text-sm font-semibold text-slate-100">
              Weekly Study Hours Trend
            </h3>
            <span className="inline-flex items-center gap-1 text-xs font-mono tabular-nums text-blue-400">
              <Clock className="w-3.5 h-3.5" />
              {data?.kpis.weeklyStudyHours ?? 0}h total
            </span>
          </div>
          <div className="h-64">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={data?.weeklyStudy ?? []}>
                <CartesianGrid strokeDasharray="3 3" stroke="#1E293B" vertical={false} />
                <XAxis dataKey="day" stroke="#64748B" fontSize={11} />
                <YAxis stroke="#64748B" fontSize={11} unit="h" />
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
        </section>

        <section className="bg-[#111827] border border-slate-800/90 rounded-xl p-5">
          <div className="flex items-center justify-between mb-4">
            <h3 className="font-display text-sm font-semibold text-slate-100">
              Quiz Accuracy Progression
            </h3>
            <span className="text-xs font-mono tabular-nums text-violet-400">
              Mean {data?.kpis.avgQuizScore ?? 0}%
            </span>
          </div>
          <div className="h-64">
            <ResponsiveContainer width="100%" height="100%">
              <LineChart data={data?.quizTrend ?? []}>
                <CartesianGrid strokeDasharray="3 3" stroke="#1E293B" />
                <XAxis dataKey="subject" stroke="#64748B" fontSize={11} />
                <YAxis stroke="#64748B" fontSize={11} domain={[0, 100]} unit="%" />
                <Tooltip
                  contentStyle={{
                    backgroundColor: '#0D152B',
                    borderColor: '#334155',
                    borderRadius: 8,
                    fontSize: 12,
                  }}
                />
                <Line
                  type="monotone"
                  dataKey="percentage"
                  name="Score %"
                  stroke="#7C3AED"
                  strokeWidth={2}
                  dot={{ r: 4, fill: '#7C3AED' }}
                />
              </LineChart>
            </ResponsiveContainer>
          </div>
        </section>
      </div>

      {/* Task Ratio + Subject Breakdown */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        <section className="lg:col-span-4 bg-[#111827] border border-slate-800/90 rounded-xl p-5">
          <h3 className="font-display text-sm font-semibold text-slate-100 mb-4">
            Task Completion Ratio
          </h3>
          <div className="h-56">
            <ResponsiveContainer width="100%" height="100%">
              <PieChart>
                <Pie
                  data={data?.taskBreakdown ?? []}
                  dataKey="value"
                  nameKey="name"
                  innerRadius={48}
                  outerRadius={76}
                  paddingAngle={4}
                >
                  {(data?.taskBreakdown ?? []).map((_, idx) => (
                    <Cell key={idx} fill={pieColors[idx % pieColors.length]} />
                  ))}
                </Pie>
                <Tooltip
                  contentStyle={{
                    backgroundColor: '#0D152B',
                    borderColor: '#334155',
                    borderRadius: 8,
                    fontSize: 12,
                  }}
                />
              </PieChart>
            </ResponsiveContainer>
          </div>
          <div className="flex justify-center gap-6 text-xs text-slate-300 tabular-nums">
            <span>Completed: {data?.kpis.completedTasks ?? 0}</span>
            <span>Pending: {data?.kpis.pendingTasks ?? 0}</span>
          </div>
        </section>

        <section className="lg:col-span-8 bg-[#111827] border border-slate-800/90 rounded-xl overflow-hidden">
          <div className="px-5 py-4 border-b border-slate-800">
            <h3 className="font-display text-sm font-semibold text-slate-100">
              Subject Performance &amp; Study Hours Summary
            </h3>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="bg-[#0D152B] text-slate-400 border-b border-slate-800">
                <tr>
                  <th className="py-3 px-4 font-medium">Subject</th>
                  <th className="py-3 px-4 font-medium">Avg Quiz %</th>
                  <th className="py-3 px-4 font-medium">Study Hours</th>
                  <th className="py-3 px-4 font-medium">Priority Score</th>
                  <th className="py-3 px-4 font-medium">Status</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-800/80">
                {(data?.subjectPerformance ?? []).map((sp) => (
                  <tr key={sp.subjectName}>
                    <td className="py-3 px-4 font-medium text-slate-100">{sp.subjectName}</td>
                    <td className="py-3 px-4 font-mono tabular-nums text-slate-300">
                      {sp.avgQuizScore}%
                    </td>
                    <td className="py-3 px-4 font-mono tabular-nums text-slate-300">
                      {sp.studyHours}h
                    </td>
                    <td className="py-3 px-4 font-mono tabular-nums text-blue-400">
                      {sp.priorityScore}
                    </td>
                    <td className="py-3 px-4 text-slate-300">{sp.tier}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      </div>
    </div>
  );
}
