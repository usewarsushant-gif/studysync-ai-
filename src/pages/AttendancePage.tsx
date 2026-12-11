import React, { useCallback, useEffect, useState } from 'react';
import {
  AlertCircle,
  AlertTriangle,
  CalendarCheck,
  CheckCircle2,
  Loader2,
  Plus,
  ShieldCheck,
  Trash2,
} from 'lucide-react';
import {
  Bar,
  BarChart,
  CartesianGrid,
  ReferenceLine,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { useAuth } from '../context/AuthContext';
import { apiClient } from '../services/apiClient';
import type { AttendanceRecordItem, AttendanceSubjectItem } from '../types';

export function AttendancePage() {
  const { dbUser, enrollments } = useAuth();
  const isPrivileged = dbUser?.roleName === 'faculty' || dbUser?.roleName === 'admin';

  const [subjects, setSubjects] = useState<AttendanceSubjectItem[]>([]);
  const [records, setRecords] = useState<AttendanceRecordItem[]>([]);
  const [overallPct, setOverallPct] = useState(100);
  const [shortageCount, setShortageCount] = useState(0);
  const [threshold, setThreshold] = useState(75);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // Add Subject form
  const [subCode, setSubCode] = useState('');
  const [subName, setSubName] = useState('');
  const [subTarget, setSubTarget] = useState(75);

  // Record Attendance form
  const [selectedSubjectId, setSelectedSubjectId] = useState<number>(0);
  const [sessionDate, setSessionDate] = useState(() => new Date().toISOString().slice(0, 10));
  const [recordStatus, setRecordStatus] = useState<'present' | 'absent'>('present');
  const [sourceType, setSourceType] = useState<'manual' | 'verified'>('manual');
  const [notes, setNotes] = useState('');

  const loadData = useCallback(async () => {
    setLoading(true);
    try {
      const res = await apiClient.getAttendanceOverview();
      setSubjects(res.subjects);
      setRecords(res.records);
      setOverallPct(res.overallPercentage);
      setShortageCount(res.shortageCount);
      setThreshold(res.attendanceThreshold);
      if (res.subjects.length > 0 && selectedSubjectId === 0) {
        setSelectedSubjectId(res.subjects[0].id);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load attendance data.');
    } finally {
      setLoading(false);
    }
  }, [selectedSubjectId]);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  const handleAddSubject = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!subCode.trim() || !subName.trim()) return;
    setBusy(true);
    setError(null);
    try {
      const res = await apiClient.createAttendanceSubject({
        code: subCode.trim(),
        name: subName.trim(),
        targetPercentage: Number(subTarget) || 75,
      });
      setSubCode('');
      setSubName('');
      setSelectedSubjectId(res.subject.id);
      await loadData();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to add subject.');
    } finally {
      setBusy(false);
    }
  };

  const handleQuickAddEnrolled = async (code: string, name: string, subjectId: number) => {
    setBusy(true);
    setError(null);
    try {
      await apiClient.createAttendanceSubject({
        code,
        name,
        subjectId,
        targetPercentage: threshold,
      });
      await loadData();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to add enrolled subject.');
    } finally {
      setBusy(false);
    }
  };

  const handleRecordClass = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedSubjectId) return;
    setBusy(true);
    setError(null);
    try {
      await apiClient.createAttendanceRecord({
        attendanceSubjectId: selectedSubjectId,
        sessionDate,
        status: recordStatus,
        sourceType: isPrivileged ? sourceType : 'manual',
        notes: notes.trim(),
      });
      setNotes('');
      await loadData();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to record attendance.');
    } finally {
      setBusy(false);
    }
  };

  const handleToggleRecordStatus = async (rec: AttendanceRecordItem) => {
    setError(null);
    try {
      await apiClient.updateAttendanceRecord(rec.id, {
        status: rec.status === 'present' ? 'absent' : 'present',
      });
      await loadData();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to update record.');
    }
  };

  const handleVerifyRecord = async (rec: AttendanceRecordItem) => {
    setError(null);
    try {
      await apiClient.updateAttendanceRecord(rec.id, {
        sourceType: rec.sourceType === 'verified' ? 'manual' : 'verified',
      });
      await loadData();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to update verification state.');
    }
  };

  const handleDeleteRecord = async (id: number) => {
    await apiClient.deleteAttendanceRecord(id);
    await loadData();
  };

  const handleDeleteSubject = async (id: number) => {
    await apiClient.deleteAttendanceSubject(id);
    if (selectedSubjectId === id) setSelectedSubjectId(0);
    await loadData();
  };

  const subjectById = new Map(subjects.map((s) => [s.id, s]));

  return (
    <div className="space-y-6">
      <div className="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-4">
        <div>
          <h2 className="font-display text-xl font-semibold text-slate-100">
            Smart Attendance Management
          </h2>
          <p className="text-xs text-slate-400 mt-1">
            Track subject-wise attendance, detect shortages below target ({threshold}%), calculate exact classes needed, and clearly distinguish student manual logs from faculty-verified records.
          </p>
        </div>

        <div className="flex items-center gap-4 text-xs bg-[#111827] border border-slate-800 rounded-xl px-4 py-2.5">
          <div>
            <span className="text-slate-400 block">Overall Attendance</span>
            <span
              className={`font-mono text-lg font-bold tabular-nums ${
                overallPct < threshold ? 'text-rose-400' : 'text-emerald-400'
              }`}
            >
              {overallPct}%
            </span>
          </div>
          <div className="h-8 w-px bg-slate-800" />
          <div>
            <span className="text-slate-400 block">Shortage Alerts</span>
            <span className="font-mono text-lg font-bold text-amber-300 tabular-nums">
              {shortageCount}
            </span>
          </div>
        </div>
      </div>

      {error && (
        <div className="p-3.5 rounded-xl bg-rose-950/30 border border-rose-800/70 text-xs text-rose-300 flex items-center gap-2">
          <AlertCircle className="w-4 h-4 shrink-0" />
          <span>{error}</span>
        </div>
      )}

      {/* Forms Grid */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <form
          onSubmit={handleAddSubject}
          className="bg-[#111827] border border-slate-800/90 rounded-xl p-5 space-y-4"
        >
          <div className="flex items-center justify-between">
            <h3 className="text-sm font-semibold text-slate-100 flex items-center gap-2">
              <Plus className="w-4 h-4 text-blue-400" />
              <span>Add Attendance Subject</span>
            </h3>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <input
              type="text"
              required
              value={subCode}
              onChange={(e) => setSubCode(e.target.value)}
              placeholder="Code (e.g. CS501)"
              className="px-3 py-2 rounded-lg bg-[#0A0F1E] border border-slate-800 text-xs text-slate-100"
            />
            <input
              type="text"
              required
              value={subName}
              onChange={(e) => setSubName(e.target.value)}
              placeholder="Subject Name"
              className="px-3 py-2 rounded-lg bg-[#0A0F1E] border border-slate-800 text-xs text-slate-100"
            />
            <input
              type="number"
              min={50}
              max={99}
              value={subTarget}
              onChange={(e) => setSubTarget(Number(e.target.value))}
              aria-label="Target percentage"
              className="px-3 py-2 rounded-lg bg-[#0A0F1E] border border-slate-800 text-xs text-slate-100 font-mono tabular-nums"
            />
          </div>
          <button
            type="submit"
            disabled={busy}
            className="px-4 py-2 rounded-lg bg-blue-600 hover:bg-blue-500 disabled:opacity-50 text-xs font-medium text-white"
          >
            Add Subject
          </button>

          {enrollments.length > 0 && (
            <div className="pt-2 border-t border-slate-800/80">
              <p className="text-[11px] text-slate-400 mb-2">
                Quick-import from enrolled courses:
              </p>
              <div className="flex flex-wrap gap-1.5">
                {enrollments
                  .filter((e) => !subjects.some((s) => s.code === e.code))
                  .map((e) => (
                    <button
                      key={e.id}
                      type="button"
                      onClick={() => void handleQuickAddEnrolled(e.code, e.name, e.subjectId)}
                      className="px-2.5 py-1 rounded bg-[#0A0F1E] border border-slate-800 hover:border-blue-500/40 text-[11px] text-slate-300"
                    >
                      + {e.code}
                    </button>
                  ))}
              </div>
            </div>
          )}
        </form>

        <form
          onSubmit={handleRecordClass}
          className="bg-[#111827] border border-slate-800/90 rounded-xl p-5 space-y-4"
        >
          <h3 className="text-sm font-semibold text-slate-100 flex items-center gap-2">
            <CalendarCheck className="w-4 h-4 text-emerald-400" />
            <span>Record Class Attendance</span>
          </h3>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <select
              value={selectedSubjectId}
              onChange={(e) => setSelectedSubjectId(Number(e.target.value))}
              className="px-3 py-2 rounded-lg bg-[#0A0F1E] border border-slate-800 text-xs text-slate-100"
            >
              <option value={0}>Select subject...</option>
              {subjects.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.code} — {s.name}
                </option>
              ))}
            </select>
            <input
              type="date"
              required
              value={sessionDate}
              onChange={(e) => setSessionDate(e.target.value)}
              className="px-3 py-2 rounded-lg bg-[#0A0F1E] border border-slate-800 text-xs text-slate-100 font-mono"
            />
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <select
              value={recordStatus}
              onChange={(e) => setRecordStatus(e.target.value as 'present' | 'absent')}
              className="px-3 py-2 rounded-lg bg-[#0A0F1E] border border-slate-800 text-xs text-slate-100"
            >
              <option value="present">Present</option>
              <option value="absent">Absent</option>
            </select>

            {isPrivileged ? (
              <select
                value={sourceType}
                onChange={(e) => setSourceType(e.target.value as 'manual' | 'verified')}
                className="px-3 py-2 rounded-lg bg-[#0A0F1E] border border-slate-800 text-xs text-slate-100"
              >
                <option value="manual">Manual Self-Log</option>
                <option value="verified">Officially Verified</option>
              </select>
            ) : (
              <div className="px-3 py-2 rounded-lg bg-[#0A0F1E] border border-slate-800 text-xs text-slate-400 flex items-center">
                Source: Manual Student Log
              </div>
            )}

            <input
              type="text"
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              placeholder="Optional lecture note..."
              className="px-3 py-2 rounded-lg bg-[#0A0F1E] border border-slate-800 text-xs text-slate-100"
            />
          </div>

          <button
            type="submit"
            disabled={!selectedSubjectId || busy}
            className="px-4 py-2 rounded-lg bg-emerald-600 hover:bg-emerald-500 disabled:opacity-50 text-xs font-medium text-white"
          >
            Save Attendance Entry
          </button>
        </form>
      </div>

      {/* Subject Analytics & Shortage Calculator */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        <div className="lg:col-span-7 bg-[#111827] border border-slate-800/90 rounded-xl p-5">
          <h3 className="text-sm font-semibold text-slate-100 mb-4">
            Subject-Wise Breakdown &amp; Recovery Target
          </h3>
          {loading ? (
            <p className="text-xs text-slate-400">Loading attendance analytics...</p>
          ) : subjects.length === 0 ? (
            <p className="text-xs text-slate-500 py-6 text-center">
              Add a subject above or quick-import from your enrolled courses to start tracking attendance.
            </p>
          ) : (
            <div className="divide-y divide-slate-800/80">
              {subjects.map((sub) => (
                <div key={sub.id} className="py-3.5 first:pt-0 last:pb-0 space-y-2">
                  <div className="flex items-center justify-between gap-3">
                    <div className="min-w-0">
                      <p className="text-xs font-semibold text-slate-100 truncate">
                        {sub.code} · {sub.name}
                      </p>
                      <p className="text-[11px] text-slate-400 tabular-nums mt-0.5">
                        {sub.attendedClasses}/{sub.totalClasses} classes · {sub.manualCount} manual ·{' '}
                        {sub.verifiedCount} verified · Target {sub.targetPercentage}%
                      </p>
                    </div>
                    <div className="flex items-center gap-3 shrink-0">
                      <span
                        className={`font-mono text-base font-bold tabular-nums ${
                          sub.shortage ? 'text-rose-400' : 'text-emerald-400'
                        }`}
                      >
                        {sub.percentage}%
                      </span>
                      <button
                        type="button"
                        onClick={() => void handleDeleteSubject(sub.id)}
                        aria-label={`Delete ${sub.name}`}
                        className="p-1 text-slate-500 hover:text-rose-400"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>
                  {sub.shortage ? (
                    <p className="text-[11px] text-amber-300 flex items-center gap-1.5">
                      <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
                      <span>
                        Shortage alert: Attend{' '}
                        <strong className="font-mono tabular-nums">{sub.classesNeeded}</strong>{' '}
                        consecutive class{sub.classesNeeded === 1 ? '' : 'es'} to reach{' '}
                        {sub.targetPercentage}%.
                      </span>
                    </p>
                  ) : (
                    <p className="text-[11px] text-emerald-400/90 flex items-center gap-1.5">
                      <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
                      <span>On track above {sub.targetPercentage}% requirement.</span>
                    </p>
                  )}
                </div>
              ))}
            </div>
          )}
        </div>

        <div className="lg:col-span-5 bg-[#111827] border border-slate-800/90 rounded-xl p-5">
          <h3 className="text-sm font-semibold text-slate-100 mb-4">
            Attendance % by Subject
          </h3>
          <div className="h-64">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={subjects}>
                <CartesianGrid strokeDasharray="3 3" stroke="#1E293B" vertical={false} />
                <XAxis dataKey="code" stroke="#64748B" fontSize={11} tickLine={false} />
                <YAxis stroke="#64748B" fontSize={11} tickLine={false} domain={[0, 100]} unit="%" />
                <Tooltip
                  contentStyle={{
                    backgroundColor: '#0D152B',
                    borderColor: '#334155',
                    borderRadius: 8,
                    fontSize: 12,
                  }}
                />
                <ReferenceLine y={threshold} stroke="#F59E0B" strokeDasharray="3 3" />
                <Bar dataKey="percentage" name="Attendance %" fill="#2563EB" radius={[4, 4, 0, 0]} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </div>
      </div>

      {/* Attendance Log Ledger */}
      <div className="bg-[#111827] border border-slate-800/90 rounded-xl p-5">
        <h3 className="text-sm font-semibold text-slate-100 mb-4">
          Class Attendance Log (Manual vs Verified)
        </h3>
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead>
              <tr className="border-b border-slate-800 text-slate-400">
                <th className="py-2 pr-4 font-medium">Date</th>
                <th className="py-2 pr-4 font-medium">Subject</th>
                <th className="py-2 pr-4 font-medium">Status</th>
                <th className="py-2 pr-4 font-medium">Record Source</th>
                <th className="py-2 pr-4 font-medium">Notes</th>
                <th className="py-2 font-medium text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-800/60">
              {records.map((rec) => {
                const sub = subjectById.get(rec.attendanceSubjectId);
                const isVerified = rec.sourceType === 'verified';
                return (
                  <tr key={rec.id} className="text-slate-300">
                    <td className="py-2.5 pr-4 font-mono tabular-nums whitespace-nowrap">
                      {rec.sessionDate}
                    </td>
                    <td className="py-2.5 pr-4 font-medium text-slate-100">
                      {sub ? `${sub.code} · ${sub.name}` : `Subject #${rec.attendanceSubjectId}`}
                    </td>
                    <td className="py-2.5 pr-4 capitalize">
                      <span
                        className={
                          rec.status === 'present' ? 'text-emerald-400 font-medium' : 'text-rose-400 font-medium'
                        }
                      >
                        {rec.status}
                      </span>
                    </td>
                    <td className="py-2.5 pr-4">
                      {isVerified ? (
                        <span className="inline-flex items-center gap-1 text-emerald-300 font-medium">
                          <ShieldCheck className="w-3.5 h-3.5" />
                          <span>Officially Verified</span>
                        </span>
                      ) : (
                        <span className="text-slate-400">Manual Log</span>
                      )}
                    </td>
                    <td className="py-2.5 pr-4 text-slate-400 max-w-xs truncate">
                      {rec.notes || '—'}
                    </td>
                    <td className="py-2.5 text-right whitespace-nowrap space-x-2">
                      {(!isVerified || isPrivileged) && (
                        <button
                          type="button"
                          onClick={() => void handleToggleRecordStatus(rec)}
                          className="text-blue-400 hover:text-blue-300"
                        >
                          Toggle Status
                        </button>
                      )}
                      {isPrivileged && (
                        <button
                          type="button"
                          onClick={() => void handleVerifyRecord(rec)}
                          className="text-emerald-400 hover:text-emerald-300"
                        >
                          {isVerified ? 'Unverify' : 'Verify'}
                        </button>
                      )}
                      {(!isVerified || isPrivileged) && (
                        <button
                          type="button"
                          onClick={() => void handleDeleteRecord(rec.id)}
                          className="text-slate-500 hover:text-rose-400"
                        >
                          Delete
                        </button>
                      )}
                    </td>
                  </tr>
                );
              })}
              {records.length === 0 && (
                <tr>
                  <td colSpan={6} className="py-8 text-center text-slate-500">
                    No attendance classes logged yet.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
