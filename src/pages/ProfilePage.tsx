import React, { useEffect, useState } from 'react';
import { BookMarked, Check, ExternalLink, Save, Trash2, UserCheck } from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { apiClient } from '../services/apiClient';

export function ProfilePage() {
  const { dbUser, enrollments, subjects, refreshContext } = useAuth();
  const [displayName, setDisplayName] = useState('');
  const [branch, setBranch] = useState('');
  const [semester, setSemester] = useState('');
  const [college, setCollege] = useState('');
  const [dailyGoal, setDailyGoal] = useState(4);
  const [saving, setSaving] = useState(false);
  const [savedMsg, setSavedMsg] = useState<string | null>(null);

  const [newSubjectId, setNewSubjectId] = useState<number>(0);
  const [newExamDate, setNewExamDate] = useState('');

  useEffect(() => {
    if (dbUser) {
      setDisplayName(dbUser.displayName);
      setBranch(dbUser.branch);
      setSemester(dbUser.semester);
      setCollege(dbUser.college);
      setDailyGoal(dbUser.dailyStudyGoalHours);
    }
  }, [dbUser]);

  useEffect(() => {
    if (subjects.length > 0 && newSubjectId === 0) {
      setNewSubjectId(subjects[0].id);
    }
  }, [subjects, newSubjectId]);

  const handleSaveProfile = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    setSavedMsg(null);
    try {
      await apiClient.updateProfile({
        displayName,
        branch,
        semester,
        college,
        dailyStudyGoalHours: dailyGoal,
      });
      await refreshContext();
      setSavedMsg('Profile & daily study goal saved.');
    } finally {
      setSaving(false);
    }
  };

  const handleEnroll = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newSubjectId) return;
    await apiClient.upsertEnrollment({
      subjectId: newSubjectId,
      examDate: newExamDate,
    });
    setNewExamDate('');
    await refreshContext();
  };

  const handleRemoveEnrollment = async (subjectId: number) => {
    await apiClient.deleteEnrollment(subjectId);
    await refreshContext();
  };

  return (
    <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
      <form
        onSubmit={handleSaveProfile}
        className="lg:col-span-6 bg-[#111827] border border-slate-800/90 rounded-xl p-6 space-y-4"
      >
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2">
            <UserCheck className="w-4 h-4 text-blue-400" />
            <h2 className="font-display text-base font-semibold text-slate-100">
              Academic Profile
            </h2>
          </div>
          <span className="text-xs text-violet-300 capitalize font-medium">
            Role: {dbUser?.roleName}
          </span>
        </div>

        <div>
          <label className="block text-xs text-slate-400 mb-1">Full Name</label>
          <input
            type="text"
            required
            value={displayName}
            onChange={(e) => setDisplayName(e.target.value)}
            className="w-full px-3 py-2 rounded-lg bg-[#0A0F1E] border border-slate-800 text-sm text-slate-100"
          />
        </div>

        <div>
          <label className="block text-xs text-slate-400 mb-1">University Email</label>
          <input
            type="text"
            disabled
            value={dbUser?.email ?? ''}
            className="w-full px-3 py-2 rounded-lg bg-[#0A0F1E]/60 border border-slate-800 text-sm text-slate-400"
          />
        </div>

        <div className="grid grid-cols-2 gap-3">
          <div>
            <label className="block text-xs text-slate-400 mb-1">Branch / Department</label>
            <input
              type="text"
              required
              value={branch}
              onChange={(e) => setBranch(e.target.value)}
              className="w-full px-3 py-2 rounded-lg bg-[#0A0F1E] border border-slate-800 text-xs text-slate-100"
            />
          </div>
          <div>
            <label className="block text-xs text-slate-400 mb-1">Semester</label>
            <input
              type="text"
              required
              value={semester}
              onChange={(e) => setSemester(e.target.value)}
              className="w-full px-3 py-2 rounded-lg bg-[#0A0F1E] border border-slate-800 text-xs text-slate-100"
            />
          </div>
        </div>

        <div className="grid grid-cols-2 gap-3">
          <div>
            <label className="block text-xs text-slate-400 mb-1">College / Institute</label>
            <input
              type="text"
              value={college}
              onChange={(e) => setCollege(e.target.value)}
              className="w-full px-3 py-2 rounded-lg bg-[#0A0F1E] border border-slate-800 text-xs text-slate-100"
            />
          </div>
          <div>
            <label className="block text-xs text-slate-400 mb-1">Daily Study Goal (Hours)</label>
            <input
              type="number"
              min={0.5}
              max={16}
              step={0.5}
              value={dailyGoal}
              onChange={(e) => setDailyGoal(Number(e.target.value))}
              className="w-full px-3 py-2 rounded-lg bg-[#0A0F1E] border border-slate-800 text-xs text-slate-100 font-mono"
            />
          </div>
        </div>

        {savedMsg && (
          <p className="text-xs text-emerald-400 flex items-center gap-1.5">
            <Check className="w-3.5 h-3.5" />
            <span>{savedMsg}</span>
          </p>
        )}

        <div className="flex items-center justify-between pt-2">
          <a
            href="/api/docs"
            target="_blank"
            rel="noreferrer"
            className="inline-flex items-center gap-1.5 text-xs text-blue-400 hover:text-blue-300"
          >
            <span>OpenAPI 3.0 Docs</span>
            <ExternalLink className="w-3.5 h-3.5" />
          </a>

          <button
            type="submit"
            disabled={saving}
            className="inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-blue-600 hover:bg-blue-500 text-xs font-medium text-white"
          >
            <Save className="w-3.5 h-3.5" />
            <span>{saving ? 'Saving...' : 'Save Profile'}</span>
          </button>
        </div>
      </form>

      {/* Enrolled Subjects & Exam Dates */}
      <section className="lg:col-span-6 bg-[#111827] border border-slate-800/90 rounded-xl p-6 space-y-4">
        <div className="flex items-center gap-2">
          <BookMarked className="w-4 h-4 text-violet-400" />
          <h2 className="font-display text-base font-semibold text-slate-100">
            Enrolled Subjects &amp; Examination Dates
          </h2>
        </div>

        <form onSubmit={handleEnroll} className="grid grid-cols-1 sm:grid-cols-12 gap-2.5 items-end">
          <div className="sm:col-span-6">
            <label className="block text-[11px] text-slate-400 mb-1">Subject</label>
            <select
              value={newSubjectId}
              onChange={(e) => setNewSubjectId(Number(e.target.value))}
              className="w-full px-2.5 py-2 rounded-lg bg-[#0A0F1E] border border-slate-800 text-xs text-slate-100"
            >
              {subjects.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.code} · {s.name}
                </option>
              ))}
            </select>
          </div>
          <div className="sm:col-span-4">
            <label className="block text-[11px] text-slate-400 mb-1">Exam Date</label>
            <input
              type="date"
              value={newExamDate}
              onChange={(e) => setNewExamDate(e.target.value)}
              className="w-full px-2.5 py-2 rounded-lg bg-[#0A0F1E] border border-slate-800 text-xs text-slate-100 font-mono"
            />
          </div>
          <div className="sm:col-span-2">
            <button
              type="submit"
              className="w-full py-2 rounded-lg bg-slate-800 hover:bg-slate-700 text-xs font-medium text-white"
            >
              Enroll
            </button>
          </div>
        </form>

        <div className="divide-y divide-slate-800/80">
          {enrollments.map((en) => (
            <div key={en.id} className="py-3 flex items-center justify-between gap-3 text-xs">
              <div>
                <p className="font-medium text-slate-100">
                  {en.code} · {en.name}
                </p>
                <p className="text-[11px] text-slate-400 capitalize">
                  {en.difficulty} · {en.credits} credits · Exam:{' '}
                  <span className="font-mono text-blue-400">{en.examDate || 'TBD'}</span>
                </p>
              </div>
              <button
                type="button"
                onClick={() => void handleRemoveEnrollment(en.subjectId)}
                className="text-slate-500 hover:text-rose-400"
              >
                <Trash2 className="w-3.5 h-3.5" />
              </button>
            </div>
          ))}
        </div>
      </section>
    </div>
  );
}
