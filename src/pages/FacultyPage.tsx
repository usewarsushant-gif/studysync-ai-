import React, { useCallback, useEffect, useState } from 'react';
import {
  ClipboardPlus,
  FileText,
  Megaphone,
  ShieldAlert,
  UploadCloud,
} from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { apiClient } from '../services/apiClient';
import type { FacultyOverview } from '../types';

export function FacultyPage() {
  const { dbUser, refreshContext } = useAuth();
  const [data, setData] = useState<FacultyOverview | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [toast, setToast] = useState<string | null>(null);

  // Assignment form
  const [assignSubjectId, setAssignSubjectId] = useState<number>(0);
  const [assignTitle, setAssignTitle] = useState('');
  const [assignDesc, setAssignDesc] = useState('');
  const [assignDue, setAssignDue] = useState(
    new Date(Date.now() + 5 * 86400000).toISOString().slice(0, 10)
  );
  const [assignMarks, setAssignMarks] = useState(20);

  // Announcement form
  const [annTitle, setAnnTitle] = useState('');
  const [annBody, setAnnBody] = useState('');
  const [annAudience, setAnnAudience] = useState<'students' | 'all'>('students');

  // Notes upload
  const [noteTitle, setNoteTitle] = useState('');
  const [noteSubjectId, setNoteSubjectId] = useState<number>(0);
  const [uploading, setUploading] = useState(false);

  const loadFaculty = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await apiClient.getFacultyOverview();
      setData(res);
      if (res.subjects.length > 0 && assignSubjectId === 0) {
        setAssignSubjectId(res.subjects[0].id);
        setNoteSubjectId(res.subjects[0].id);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load faculty portal.');
    } finally {
      setLoading(false);
    }
  }, [assignSubjectId]);

  useEffect(() => {
    if (dbUser?.roleName === 'faculty' || dbUser?.roleName === 'admin') {
      void loadFaculty();
    } else {
      setLoading(false);
    }
  }, [dbUser?.roleName, loadFaculty]);

  if (dbUser?.roleName !== 'faculty' && dbUser?.roleName !== 'admin') {
    return (
      <div className="p-6 rounded-xl bg-[#111827] border border-slate-800 max-w-lg mx-auto text-center space-y-2">
        <ShieldAlert className="w-6 h-6 text-rose-400 mx-auto" />
        <h2 className="font-display text-base font-semibold text-slate-100">
          Faculty Privileges Required
        </h2>
        <p className="text-xs text-slate-400">
          Your current role is &ldquo;{dbUser?.roleName}&rdquo;. Contact an administrator to assign Faculty access.
        </p>
      </div>
    );
  }

  const handlePublishAssignment = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!assignSubjectId || !assignTitle.trim()) return;
    setError(null);
    try {
      const res = await apiClient.createFacultyAssignment({
        subjectId: assignSubjectId,
        title: assignTitle.trim(),
        description: assignDesc.trim(),
        dueDate: assignDue,
        maxMarks: assignMarks,
      });
      setAssignTitle('');
      setAssignDesc('');
      setToast(`Assignment published and synced to ${res.notifiedStudents} enrolled student(s).`);
      await loadFaculty();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to publish assignment.');
    }
  };

  const handlePublishAnnouncement = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!annTitle.trim() || !annBody.trim()) return;
    setError(null);
    try {
      await apiClient.publishAnnouncement({
        title: annTitle.trim(),
        body: annBody.trim(),
        audience: annAudience,
      });
      setAnnTitle('');
      setAnnBody('');
      setToast('Announcement published to platform feed.');
      await Promise.all([loadFaculty(), refreshContext()]);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to publish announcement.');
    }
  };

  const handleUploadNote = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setUploading(true);
    setError(null);
    const formData = new FormData();
    formData.append('file', file);
    formData.append('title', noteTitle.trim() || file.name.replace(/\.pdf$/i, ''));
    if (noteSubjectId) formData.append('subjectId', String(noteSubjectId));

    try {
      const res = await apiClient.uploadCourseNotes(formData);
      setNoteTitle('');
      setToast(`Uploaded course resource "${res.document.title}" (${res.chunkCount} chunks).`);
      await loadFaculty();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to upload course note.');
    } finally {
      setUploading(false);
      e.target.value = '';
    }
  };

  if (loading) {
    return <div className="h-64 rounded-xl bg-[#111827] border border-slate-800 animate-pulse" />;
  }

  return (
    <div className="space-y-6">
      {toast && (
        <div className="p-3.5 rounded-xl bg-emerald-950/40 border border-emerald-800/70 text-xs text-emerald-300">
          {toast}
        </div>
      )}
      {error && (
        <div className="p-3.5 rounded-xl bg-red-950/40 border border-red-900/70 text-xs text-red-300">
          {error}
        </div>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        {/* Publish Assignment */}
        <form
          onSubmit={handlePublishAssignment}
          className="bg-[#111827] border border-slate-800/90 rounded-xl p-5 space-y-3"
        >
          <div className="flex items-center gap-2">
            <ClipboardPlus className="w-4 h-4 text-blue-400" />
            <h2 className="font-display text-sm font-semibold text-slate-100">
              Publish Subject Assignment
            </h2>
          </div>

          <select
            value={assignSubjectId}
            onChange={(e) => setAssignSubjectId(Number(e.target.value))}
            className="w-full px-3 py-2 rounded-lg bg-[#0A0F1E] border border-slate-800 text-xs text-slate-100"
          >
            {(data?.subjects ?? []).map((s) => (
              <option key={s.id} value={s.id}>
                {s.code} · {s.name}
              </option>
            ))}
          </select>

          <input
            type="text"
            required
            value={assignTitle}
            onChange={(e) => setAssignTitle(e.target.value)}
            placeholder="Assignment title"
            className="w-full px-3 py-2 rounded-lg bg-[#0A0F1E] border border-slate-800 text-xs text-slate-100"
          />

          <textarea
            rows={2}
            value={assignDesc}
            onChange={(e) => setAssignDesc(e.target.value)}
            placeholder="Requirements & grading rubric..."
            className="w-full px-3 py-2 rounded-lg bg-[#0A0F1E] border border-slate-800 text-xs text-slate-100"
          />

          <div className="grid grid-cols-2 gap-3">
            <input
              type="date"
              required
              value={assignDue}
              onChange={(e) => setAssignDue(e.target.value)}
              className="w-full px-2.5 py-2 rounded-lg bg-[#0A0F1E] border border-slate-800 text-xs text-slate-100 font-mono"
            />
            <input
              type="number"
              min={1}
              max={200}
              value={assignMarks}
              onChange={(e) => setAssignMarks(Number(e.target.value))}
              className="w-full px-2.5 py-2 rounded-lg bg-[#0A0F1E] border border-slate-800 text-xs text-slate-100 font-mono"
            />
          </div>

          <button
            type="submit"
            className="w-full py-2.5 rounded-lg bg-blue-600 hover:bg-blue-500 text-xs font-medium text-white"
          >
            Publish &amp; Notify Students
          </button>
        </form>

        {/* Upload Course Material PDF */}
        <div className="bg-[#111827] border border-slate-800/90 rounded-xl p-5 space-y-3">
          <div className="flex items-center gap-2">
            <UploadCloud className="w-4 h-4 text-violet-400" />
            <h2 className="font-display text-sm font-semibold text-slate-100">
              Share Course Notes (PDF)
            </h2>
          </div>
          <p className="text-xs text-slate-400">
            Course resources become accessible in PDF Intelligence for enrolled students.
          </p>
          <select
            value={noteSubjectId}
            onChange={(e) => setNoteSubjectId(Number(e.target.value))}
            className="w-full px-3 py-2 rounded-lg bg-[#0A0F1E] border border-slate-800 text-xs text-slate-100"
          >
            {(data?.subjects ?? []).map((s) => (
              <option key={s.id} value={s.id}>
                {s.code} · {s.name}
              </option>
            ))}
          </select>
          <input
            type="text"
            value={noteTitle}
            onChange={(e) => setNoteTitle(e.target.value)}
            placeholder="Lecture note title"
            className="w-full px-3 py-2 rounded-lg bg-[#0A0F1E] border border-slate-800 text-xs text-slate-100"
          />
          <label className="block text-center px-4 py-2.5 rounded-lg bg-violet-600 hover:bg-violet-500 text-xs font-medium text-white cursor-pointer">
            {uploading ? 'Indexing Course Notes...' : 'Upload Course PDF'}
            <input
              type="file"
              accept="application/pdf,.pdf"
              disabled={uploading}
              onChange={(e) => void handleUploadNote(e)}
              className="hidden"
            />
          </label>
        </div>

        {/* Publish Announcement */}
        <form
          onSubmit={handlePublishAnnouncement}
          className="bg-[#111827] border border-slate-800/90 rounded-xl p-5 space-y-3"
        >
          <div className="flex items-center gap-2">
            <Megaphone className="w-4 h-4 text-blue-400" />
            <h2 className="font-display text-sm font-semibold text-slate-100">
              Publish Announcement
            </h2>
          </div>
          <input
            type="text"
            required
            value={annTitle}
            onChange={(e) => setAnnTitle(e.target.value)}
            placeholder="Announcement headline"
            className="w-full px-3 py-2 rounded-lg bg-[#0A0F1E] border border-slate-800 text-xs text-slate-100"
          />
          <textarea
            rows={3}
            required
            value={annBody}
            onChange={(e) => setAnnBody(e.target.value)}
            placeholder="Details for students..."
            className="w-full px-3 py-2 rounded-lg bg-[#0A0F1E] border border-slate-800 text-xs text-slate-100"
          />
          <select
            value={annAudience}
            onChange={(e) => setAnnAudience(e.target.value as 'students' | 'all')}
            className="w-full px-3 py-2 rounded-lg bg-[#0A0F1E] border border-slate-800 text-xs text-slate-100"
          >
            <option value="students">Students</option>
            <option value="all">All Roles</option>
          </select>
          <button
            type="submit"
            className="w-full py-2.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-xs font-medium text-white"
          >
            Post Announcement
          </button>
        </form>
      </div>

      {/* Published Course Materials & Assignments */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <section className="bg-[#111827] border border-slate-800/90 rounded-xl p-5 space-y-3">
          <h3 className="font-display text-sm font-semibold text-slate-100">
            Published Course Resources ({data?.courseNotes.length ?? 0})
          </h3>
          {(data?.courseNotes ?? []).length === 0 ? (
            <p className="text-xs text-slate-500">No faculty course notes uploaded yet.</p>
          ) : (
            <div className="divide-y divide-slate-800/80">
              {data?.courseNotes.map((doc) => (
                <div key={doc.id} className="py-2.5 flex items-center justify-between text-xs">
                  <div className="flex items-center gap-2 min-w-0">
                    <FileText className="w-3.5 h-3.5 text-blue-400 shrink-0" />
                    <span className="text-slate-200 truncate">{doc.title}</span>
                  </div>
                  <span className="font-mono text-slate-500 shrink-0">{doc.pageCount}p</span>
                </div>
              ))}
            </div>
          )}
        </section>

        <section className="bg-[#111827] border border-slate-800/90 rounded-xl p-5 space-y-3">
          <h3 className="font-display text-sm font-semibold text-slate-100">
            Published Assignments ({data?.assignments.length ?? 0})
          </h3>
          {(data?.assignments ?? []).length === 0 ? (
            <p className="text-xs text-slate-500">No assignments published yet.</p>
          ) : (
            <div className="divide-y divide-slate-800/80">
              {data?.assignments.map((a) => (
                <div key={a.id} className="py-2.5 flex items-center justify-between text-xs">
                  <span className="text-slate-200 truncate">{a.title}</span>
                  <span className="font-mono text-amber-300 shrink-0">
                    Due {a.dueDate} · {a.maxMarks}m
                  </span>
                </div>
              ))}
            </div>
          )}
        </section>
      </div>
    </div>
  );
}
