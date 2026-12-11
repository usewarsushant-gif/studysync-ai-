import React, { useCallback, useEffect, useState } from 'react';
import {
  AlertCircle,
  Award,
  Flame,
  Loader2,
  Lock,
  Medal,
  Target,
  Trophy,
} from 'lucide-react';
import { apiClient } from '../services/apiClient';
import type { GamificationOverview } from '../types';

export function AchievementsPage() {
  const [data, setData] = useState<GamificationOverview | null>(null);
  const [loading, setLoading] = useState(true);
  const [goalInput, setGoalInput] = useState(250);
  const [savingGoal, setSavingGoal] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const loadData = useCallback(async () => {
    setLoading(true);
    try {
      const res = await apiClient.getGamificationOverview();
      setData(res);
      setGoalInput(res.streak.weeklyGoalPoints);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load achievements.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  const handleSaveGoal = async (e: React.FormEvent) => {
    e.preventDefault();
    setSavingGoal(true);
    setError(null);
    try {
      await apiClient.updateWeeklyGoal(Number(goalInput) || 250);
      await loadData();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to update weekly goal.');
    } finally {
      setSavingGoal(false);
    }
  };

  if (loading && !data) {
    return (
      <div className="flex items-center justify-center py-20 text-slate-400 gap-2 text-sm">
        <Loader2 className="w-4 h-4 animate-spin text-blue-400" />
        <span>Loading Achievements &amp; Engagement...</span>
      </div>
    );
  }

  const streak = data?.streak;
  const weeklyGoalPct = streak
    ? Math.min(100, Math.round((streak.weeklyPoints / Math.max(1, streak.weeklyGoalPoints)) * 100))
    : 0;

  return (
    <div className="space-y-6">
      <div>
        <h2 className="font-display text-xl font-semibold text-slate-100">
          Achievements, Streaks &amp; Learning Progress
        </h2>
        <p className="text-xs text-slate-400 mt-1">
          Points and badges are awarded exclusively for verified completed activities — quizzes, study sessions, tasks, coding practice, syllabus topics, and mock exams.
        </p>
      </div>

      {error && (
        <div className="p-3.5 rounded-xl bg-rose-950/30 border border-rose-800/70 text-xs text-rose-300 flex items-center gap-2">
          <AlertCircle className="w-4 h-4 shrink-0" />
          <span>{error}</span>
        </div>
      )}

      {/* Top KPI Strip */}
      {streak && (
        <section className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
          <div className="bg-[#111827] border border-slate-800/90 rounded-xl p-5">
            <div className="flex items-center justify-between text-xs text-slate-400">
              <span>Verified Points</span>
              <Trophy className="w-4 h-4 text-amber-400" />
            </div>
            <p className="mt-2 font-mono text-2xl font-bold text-slate-50 tabular-nums">
              {streak.totalPoints}
            </p>
            <p className="mt-1 text-xs text-slate-400 tabular-nums">
              Level {streak.level} · Next level at {streak.nextLevelThreshold} pts
            </p>
            <div className="mt-2.5 h-1.5 w-full rounded-full bg-slate-800 overflow-hidden">
              <div
                className="h-full bg-blue-500 transition-all"
                style={{ width: `${streak.levelProgressPct}%` }}
              />
            </div>
          </div>

          <div className="bg-[#111827] border border-slate-800/90 rounded-xl p-5">
            <div className="flex items-center justify-between text-xs text-slate-400">
              <span>Active Study Streak</span>
              <Flame className="w-4 h-4 text-orange-400" />
            </div>
            <p className="mt-2 font-mono text-2xl font-bold text-slate-50 tabular-nums">
              {streak.currentStreak} day{streak.currentStreak === 1 ? '' : 's'}
            </p>
            <p className="mt-1 text-xs text-slate-400 tabular-nums">
              Best streak: {streak.longestStreak} days
            </p>
          </div>

          <div className="bg-[#111827] border border-slate-800/90 rounded-xl p-5">
            <div className="flex items-center justify-between text-xs text-slate-400">
              <span>Weekly Goal Progress</span>
              <Target className="w-4 h-4 text-emerald-400" />
            </div>
            <p className="mt-2 font-mono text-2xl font-bold text-slate-50 tabular-nums">
              {streak.weeklyPoints}{' '}
              <span className="text-sm font-normal text-slate-400">
                / {streak.weeklyGoalPoints}
              </span>
            </p>
            <div className="mt-2.5 h-1.5 w-full rounded-full bg-slate-800 overflow-hidden">
              <div
                className="h-full bg-emerald-500 transition-all"
                style={{ width: `${weeklyGoalPct}%` }}
              />
            </div>
          </div>

          <form
            onSubmit={handleSaveGoal}
            className="bg-[#111827] border border-slate-800/90 rounded-xl p-5 space-y-2.5"
          >
            <label className="block text-xs text-slate-400">Adjust Weekly Points Target</label>
            <div className="flex gap-2">
              <input
                type="number"
                min={50}
                max={2000}
                step={25}
                value={goalInput}
                onChange={(e) => setGoalInput(Number(e.target.value))}
                className="w-full px-3 py-1.5 rounded-lg bg-[#0A0F1E] border border-slate-800 text-xs text-slate-100 font-mono tabular-nums"
              />
              <button
                type="submit"
                disabled={savingGoal}
                className="px-3 py-1.5 rounded-lg bg-blue-600 hover:bg-blue-500 text-xs font-medium text-white whitespace-nowrap"
              >
                {savingGoal ? '...' : 'Save'}
              </button>
            </div>
            <p className="text-[11px] text-slate-500">Range: 50 – 2000 pts/week</p>
          </form>
        </section>
      )}

      {/* Achievement Badges */}
      {data && (
        <section className="bg-[#111827] border border-slate-800/90 rounded-xl p-5 space-y-4">
          <div className="flex items-center justify-between">
            <h3 className="text-sm font-semibold text-slate-100 flex items-center gap-2">
              <Award className="w-4 h-4 text-violet-400" />
              <span>Achievement Badges</span>
            </h3>
            <span className="text-xs text-slate-400 font-mono tabular-nums">
              {data.badges.filter((b) => b.unlocked).length} / {data.badges.length} unlocked
            </span>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
            {data.badges.map((badge) => (
              <div
                key={badge.badgeKey}
                className={`p-4 rounded-lg border space-y-1.5 ${
                  badge.unlocked
                    ? 'bg-[#0A0F1E] border-blue-500/40'
                    : 'bg-[#0A0F1E]/50 border-slate-800/80 opacity-70'
                }`}
              >
                <div className="flex items-center justify-between text-xs">
                  <span className="font-mono text-[11px] uppercase text-slate-400">
                    {badge.category}
                  </span>
                  {badge.unlocked ? (
                    <Medal className="w-4 h-4 text-amber-400" />
                  ) : (
                    <Lock className="w-3.5 h-3.5 text-slate-600" />
                  )}
                </div>
                <p className="text-xs font-semibold text-slate-100">{badge.title}</p>
                <p className="text-[11px] text-slate-400 leading-relaxed">{badge.description}</p>
                <p className="text-[11px] font-mono text-emerald-400 pt-1">
                  +{badge.pointsBonus} bonus pts
                </p>
              </div>
            ))}
          </div>
        </section>
      )}

      {/* Leaderboard & Point History */}
      {data && (
        <section className="grid grid-cols-1 lg:grid-cols-12 gap-6">
          <div className="lg:col-span-5 bg-[#111827] border border-slate-800/90 rounded-xl p-5">
            <h3 className="text-sm font-semibold text-slate-100 mb-4">
              Campus Study Leaderboard
            </h3>
            <div className="divide-y divide-slate-800/80">
              {data.leaderboard.map((row, idx) => (
                <div
                  key={row.userId}
                  className="py-2.5 flex items-center justify-between gap-3 text-xs"
                >
                  <div className="flex items-center gap-3 min-w-0">
                    <span className="font-mono text-slate-500 w-5 tabular-nums">
                      #{idx + 1}
                    </span>
                    <div className="min-w-0">
                      <p className="font-medium text-slate-100 truncate">{row.displayName}</p>
                      <p className="text-[11px] text-slate-500">
                        {row.branch} · Level {row.level} · {row.currentStreak}d streak
                      </p>
                    </div>
                  </div>
                  <span className="font-mono font-semibold text-blue-400 tabular-nums shrink-0">
                    {row.totalPoints} pts
                  </span>
                </div>
              ))}
            </div>
          </div>

          <div className="lg:col-span-7 bg-[#111827] border border-slate-800/90 rounded-xl p-5">
            <h3 className="text-sm font-semibold text-slate-100 mb-4">
              Verified Activity Points Ledger
            </h3>
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead>
                  <tr className="border-b border-slate-800 text-slate-400">
                    <th className="py-2 pr-4 font-medium">Activity</th>
                    <th className="py-2 pr-4 font-medium">Points</th>
                    <th className="py-2 font-medium">Awarded At</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-800/60">
                  {data.pointHistory.map((item) => (
                    <tr key={item.id} className="text-slate-300">
                      <td className="py-2.5 pr-4">{item.description}</td>
                      <td className="py-2.5 pr-4 font-mono text-emerald-400 tabular-nums">
                        +{item.points}
                      </td>
                      <td className="py-2.5 font-mono text-slate-400 tabular-nums whitespace-nowrap">
                        {new Date(item.createdAt).toLocaleString()}
                      </td>
                    </tr>
                  ))}
                  {data.pointHistory.length === 0 && (
                    <tr>
                      <td colSpan={3} className="py-8 text-center text-slate-500">
                        Complete a quiz, study session, task, coding challenge, or mock test to start earning verified points.
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </section>
      )}
    </div>
  );
}
