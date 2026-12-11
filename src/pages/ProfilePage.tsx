import React, { useEffect, useState } from 'react';
import {
  AlertCircle,
  BookMarked,
  Check,
  ExternalLink,
  Image as ImageIcon,
  RotateCcw,
  Save,
  Trash2,
  UserCheck,
} from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { sanitizeHttpsPhotoUrl } from '../lib/guestSession';
import { apiClient } from '../services/apiClient';

export function ProfilePage() {
  const {
    guestId,
    guestPrefs,
    dbUser,
    enrollments,
    subjects,
    refreshContext,
    updateAccountProfile,
    resetGuestWorkspace,
  } = useAuth();

  const [displayName, setDisplayName] = useState('');
  const [photoURL, setPhotoURL] = useState('');
  const [branch, setBranch] = useState('');
  const [semester, setSemester] = useState('');
  const [college, setCollege] = useState('');
  const [dailyGoal, setDailyGoal] = useState(4);
  const [saving, setSaving] = useState(false);
  const [resetting, setResetting] = useState(false);
  const [savedMsg, setSavedMsg] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const [newSubjectId, setNewSubjectId] = useState<number>(0);
  const [newExamDate, setNewExamDate] = useState('');
  const [enrolling, setEnrolling] = useState(false);

  useEffect(() => {
    setDisplayName(dbUser?.displayName || guestPrefs.displayName);
    setBranch(dbUser?.branch || guestPrefs.branch);
    setSemester(dbUser?.semester || guestPrefs.semester);
    setCollege(dbUser?.college ?? guestPrefs.college);
    setDailyGoal(dbUser?.dailyStudyGoalHours || guestPrefs.dailyStudyGoalHours);
    setPhotoURL(sanitizeHttpsPhotoUrl(guestPrefs.photoURL));
  }, [dbUser, guestPrefs]);

  useEffect(() => {
    if (subjects.length > 0 && newSubjectId === 0) {
      setNewSubjectId(subjects[0].id);
    }
  }, [subjects, newSubjectId]);

  const handleSaveProfile = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    setSavedMsg(null);
    setErrorMsg(null);

    if (displayName.trim().length < 2) {
      setErrorMsg('Display name must be at least 2 characters.');
      setSaving(false);
      return;
    }

    try {
      await updateAccountProfile({
        displayName,
        photoURL,
        branch,
        semester,
        college,
        dailyStudyGoalHours: dailyGoal,
      });
      setSavedMsg('Guest preferences saved locally and synced to your academic workspace.');
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Failed to save guest preferences.');
    } finally {
      setSaving(false);
    }
  };

  const handleResetWorkspace = async () => {
    setResetting(true);
    setSavedMsg(null);
    setErrorMsg(null);
    try {
      await resetGuestWorkspace();
      setSavedMsg('Started a fresh Guest Workspace and cleared local preferences.');
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Failed to reset guest workspace.');
    } finally {
      setResetting(false);
    }
  };

  const handleEnroll = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newSubjectId) return;
    setEnrolling(true);
    setErrorMsg(null);
    try {
      await apiClient.upsertEnrollment({
        subjectId: newSubjectId,
        examDate: newExamDate,
      });
      setNewExamDate('');
      await refreshContext();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Failed to enroll in subject.');
    } finally {
      setEnrolling(false);
    }
  };

  const handleRemoveEnrollment = async (subjectId: number) => {
    setErrorMsg(null);
    try {
      await apiClient.deleteEnrollment(subjectId);
      await refreshContext();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Failed to remove subject enrollment.');
    }
  };

  const safeAvatarUrl = sanitizeHttpsPhotoUrl(photoURL);
  const initials = (displayName || 'G')
    .split(/\s+/)
    .slice(0, 2)
    .map((p) => p[0]?.toUpperCase() || '')
    .join('');

  return (
    <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
      <form
        onSubmit={handleSaveProfile}
        className="lg:col-span-6 bg-[#111827] border border-slate-800/90 rounded-xl p-6 space-y-4"
      >
        <div className="flex items-center justify-between gap-2 flex-wrap">
          <div className="flex items-center gap-2">
            <UserCheck className="w-4 h-4 text-blue-400" />
            <h2 className="font-display text-base font-semibold text-slate-100">
              Guest Profile &amp; Local Preferences
            </h2>
          </div>
          <span className="text-xs text-blue-300 font-medium">Guest Mode Active</span>
        </div>

        <div className="p-3.5 rounded-lg bg-[#0A0F1E] border border-slate-800/90 flex items-center gap-4">
          {safeAvatarUrl ? (
            <img
              src={safeAvatarUrl}
              alt={displayName || 'Guest avatar'}
              referrerPolicy="no-referrer"
              className="w-12 h-12 rounded-full object-cover border border-blue-500/40 shrink-0"
            />
          ) : (
            <div className="w-12 h-12 rounded-full bg-blue-600/20 border border-blue-500/40 flex items-center justify-center text-sm font-semibold text-blue-300 shrink-0">
              {initials || 'G'}
            </div>
          )}
          <div className="min-w-0 flex-1 space-y-1 text-xs">
            <p className="text-slate-200 font-medium truncate">
              Workspace ID: <span className="font-mono text-slate-400">{guestId}</span>
            </p>
            <p className="text-[11px] text-slate-400">
              Preferences persist in your browser&apos;s local storage and sync to your guest workspace.
            </p>
          </div>
        </div>

        <div>
          <label className="block text-xs text-slate-400 mb-1">Display Name</label>
          <input
            type="text"
            required
            maxLength={100}
            value={displayName}
            onChange={(e) => setDisplayName(e.target.value)}
            className="w-full px-3 py-2 rounded-lg bg-[#0A0F1E] border border-slate-800 text-sm text-slate-100 focus:outline-none focus:border-blue-500"
          />
        </div>

        <div>
          <label className="block text-xs text-slate-400 mb-1">
            Avatar URL <span className="text-[11px] text-slate-500">(optional, https://)</span>
          </label>
          <div className="relative">
            <ImageIcon className="w-4 h-4 text-slate-500 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="url"
              maxLength={500}
              value={photoURL}
              onChange={(e) => setPhotoURL(e.target.value)}
              placeholder="https://example.com/avatar.jpg"
              className="w-full pl-9 pr-3 py-2 rounded-lg bg-[#0A0F1E] border border-slate-800 text-xs text-slate-100 placeholder:text-slate-600 focus:outline-none focus:border-blue-500"
            />
          </div>
        </div>

        <div className="grid grid-cols-2 gap-3">
          <div>
            <label className="block text-xs text-slate-400 mb-1">Branch / Department</label>
            <input
              type="text"
              required
              maxLength={100}
              value={branch}
              onChange={(e) => setBranch(e.target.value)}
              className="w-full px-3 py-2 rounded-lg bg-[#0A0F1E] border border-slate-800 text-xs text-slate-100 focus:outline-none focus:border-blue-500"
            />
          </div>
          <div>
            <label className="block text-xs text-slate-400 mb-1">Semester</label>
            <input
              type="text"
              required
              maxLength={40}
              value={semester}
              onChange={(e) => setSemester(e.target.value)}
              className="w-full px-3 py-2 rounded-lg bg-[#0A0F1E] border border-slate-800 text-xs text-slate-100 focus:outline-none focus:border-blue-500"
            />
          </div>
        </div>

        <div className="grid grid-cols-2 gap-3">
          <div>
            <label className="block text-xs text-slate-400 mb-1">College / Institute</label>
            <input
              type="text"
              maxLength={150}
              value={college}
              onChange={(e) => setCollege(e.target.value)}
              className="w-full px-3 py-2 rounded-lg bg-[#0A0F1E] border border-slate-800 text-xs text-slate-100 focus:outline-none focus:border-blue-500"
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
              className="w-full px-3 py-2 rounded-lg bg-[#0A0F1E] border border-slate-800 text-xs text-slate-100 font-mono focus:outline-none focus:border-blue-500"
            />
          </div>
        </div>

        {errorMsg && (
          <div className="p-3 rounded-lg bg-red-950/50 border border-red-900/70 text-xs text-red-300 flex items-center gap-2">
            <AlertCircle className="w-4 h-4 shrink-0" />
            <span>{errorMsg}</span>
          </div>
        )}

        {savedMsg && (
          <p className="text-xs text-emerald-400 flex items-center gap-1.5">
            <Check className="w-3.5 h-3.5" />
            <span>{savedMsg}</span>
          </p>
        )}

        <div className="flex flex-wrap items-center justify-between gap-3 pt-2">
          <div className="flex items-center gap-3">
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
              type="button"
              disabled={resetting}
              onClick={() => void handleResetWorkspace()}
              className="inline-flex items-center gap-1.5 text-xs text-slate-400 hover:text-rose-300 disabled:opacity-60"
            >
              <RotateCcw className="w-3.5 h-3.5" />
              <span>{resetting ? 'Resetting...' : 'New Guest Session'}</span>
            </button>
          </div>

          <button
            type="submit"
            disabled={saving}
            className="inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-blue-600 hover:bg-blue-500 text-xs font-medium text-white disabled:opacity-60"
          >
            <Save className="w-3.5 h-3.5" />
            <span>{saving ? 'Saving...' : 'Save Preferences'}</span>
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
              disabled={enrolling}
              className="w-full py-2 rounded-lg bg-slate-800 hover:bg-slate-700 text-xs font-medium text-white disabled:opacity-60"
            >
              {enrolling ? '...' : 'Enroll'}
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
