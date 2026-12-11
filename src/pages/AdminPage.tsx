import React, { useCallback, useEffect, useState } from 'react';
import {
  Activity,
  BookPlus,
  Shield,
  ShieldAlert,
  Trash2,
  Users,
} from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { apiClient } from '../services/apiClient';
import type { AdminOverview, UserRole } from '../types';

export function AdminPage() {
  const { dbUser, refreshContext } = useAuth();
  const [data, setData] = useState<AdminOverview | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  // Create Subject Form
  const [code, setCode] = useState('');
  const [name, setName] = useState('');
  const [semester, setSemester] = useState('Semester 6');
  const [credits, setCredits] = useState(4);
  const [difficulty, setDifficulty] = useState<'easy' | 'medium' | 'hard'>('medium');
  const [description, setDescription] = useState('');

  const loadAdmin = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await apiClient.getAdminOverview();
      setData(res);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load admin overview.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    if (dbUser?.roleName === 'admin') {
      void loadAdmin();
    } else {
      setLoading(false);
    }
  }, [dbUser?.roleName, loadAdmin]);

  if (dbUser?.roleName !== 'admin') {
    return (
      <div className="p-6 rounded-xl bg-[#111827] border border-slate-800 max-w-lg mx-auto text-center space-y-2">
        <ShieldAlert className="w-6 h-6 text-rose-400 mx-auto" />
        <h2 className="font-display text-base font-semibold text-slate-100">
          Administrator Access Required
        </h2>
        <p className="text-xs text-slate-400">
          Only administrators can manage roles, subjects, and system-wide logs.
        </p>
      </div>
    );
  }

  const handleRoleChange = async (userId: number, roleName: UserRole) => {
    setError(null);
    try {
      await apiClient.updateUserRole(userId, roleName);
      await Promise.all([loadAdmin(), refreshContext()]);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Role update failed.');
    }
  };

  const handleStatusToggle = async (userId: number, currentActive: boolean) => {
    setError(null);
    try {
      await apiClient.updateUserStatus(userId, !currentActive);
      await loadAdmin();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Status update failed.');
    }
  };

  const handleCreateSubject = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!code.trim() || !name.trim()) return;
    setError(null);
    try {
      await apiClient.createSubject({
        code: code.trim(),
        name: name.trim(),
        semester,
        credits,
        difficulty,
        description: description.trim(),
      });
      setCode('');
      setName('');
      setDescription('');
      await Promise.all([loadAdmin(), refreshContext()]);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to create subject.');
    }
  };

  const handleDeleteAnnouncement = async (id: number) => {
    await apiClient.deleteAnnouncement(id);
    await Promise.all([loadAdmin(), refreshContext()]);
  };

  if (loading) {
    return <div className="h-64 rounded-xl bg-[#111827] border border-slate-800 animate-pulse" />;
  }

  return (
    <div className="space-y-6">
      {error && (
        <div className="p-3.5 rounded-xl bg-red-950/40 border border-red-900/70 text-xs text-red-300">
          {error}
        </div>
      )}

      {/* Platform KPI Strip */}
      <section className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-4">
        {[
          ['Total Users', data?.stats.totalUsers ?? 0],
          ['Students', data?.stats.totalStudents ?? 0],
          ['Faculty', data?.stats.totalFaculty ?? 0],
          ['Admins', data?.stats.totalAdmins ?? 0],
          ['Subjects', data?.stats.totalSubjects ?? 0],
          ['Indexed PDFs', data?.stats.totalDocuments ?? 0],
        ].map(([label, val]) => (
          <div key={String(label)} className="bg-[#111827] border border-slate-800/90 rounded-xl p-4">
            <p className="text-[11px] text-slate-400">{label}</p>
            <p className="mt-1.5 font-display text-2xl font-bold text-slate-50 tabular-nums">
              {val}
            </p>
          </div>
        ))}
      </section>

      {/* User & Role Management Table */}
      <section className="bg-[#111827] border border-slate-800/90 rounded-xl overflow-hidden">
        <div className="px-5 py-4 border-b border-slate-800 flex items-center gap-2">
          <Users className="w-4 h-4 text-blue-400" />
          <h2 className="font-display text-sm font-semibold text-slate-100">
            User &amp; RBAC Role Management
          </h2>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="bg-[#0D152B] text-slate-400 border-b border-slate-800">
              <tr>
                <th className="py-3 px-4 font-medium">User</th>
                <th className="py-3 px-4 font-medium">Branch / Semester</th>
                <th className="py-3 px-4 font-medium">Role</th>
                <th className="py-3 px-4 font-medium">Status</th>
                <th className="py-3 px-4 font-medium">Action</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-800/80">
              {(data?.users ?? []).map((u) => (
                <tr key={u.id}>
                  <td className="py-3 px-4">
                    <p className="font-medium text-slate-100">{u.displayName}</p>
                    <p className="text-[11px] text-slate-500">{u.email}</p>
                  </td>
                  <td className="py-3 px-4 text-slate-300">
                    {u.branch} · {u.semester}
                  </td>
                  <td className="py-3 px-4">
                    <select
                      value={u.roleName}
                      onChange={(e) => void handleRoleChange(u.id, e.target.value as UserRole)}
                      className="px-2.5 py-1 rounded bg-[#0A0F1E] border border-slate-700 text-xs text-slate-100 capitalize"
                    >
                      <option value="student">student</option>
                      <option value="faculty">faculty</option>
                      <option value="admin">admin</option>
                    </select>
                  </td>
                  <td className="py-3 px-4">
                    <span className={u.isActive ? 'text-emerald-400' : 'text-rose-400'}>
                      {u.isActive ? 'Active' : 'Deactivated'}
                    </span>
                  </td>
                  <td className="py-3 px-4">
                    <button
                      type="button"
                      disabled={u.id === dbUser.id}
                      onClick={() => void handleStatusToggle(u.id, u.isActive)}
                      className="px-2.5 py-1 rounded border border-slate-700 hover:bg-slate-800 text-[11px] text-slate-300 disabled:opacity-40"
                    >
                      {u.isActive ? 'Deactivate' : 'Activate'}
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        {/* Add Subject Form */}
        <form
          onSubmit={handleCreateSubject}
          className="lg:col-span-5 bg-[#111827] border border-slate-800/90 rounded-xl p-5 space-y-3"
        >
          <div className="flex items-center gap-2">
            <BookPlus className="w-4 h-4 text-violet-400" />
            <h3 className="font-display text-sm font-semibold text-slate-100">
              Add Curriculum Subject
            </h3>
          </div>
          <div className="grid grid-cols-3 gap-2">
            <input
              type="text"
              required
              value={code}
              onChange={(e) => setCode(e.target.value)}
              placeholder="CS605"
              className="px-3 py-2 rounded-lg bg-[#0A0F1E] border border-slate-800 text-xs text-slate-100 uppercase"
            />
            <input
              type="text"
              required
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="Subject Name"
              className="col-span-2 px-3 py-2 rounded-lg bg-[#0A0F1E] border border-slate-800 text-xs text-slate-100"
            />
          </div>
          <div className="grid grid-cols-3 gap-2">
            <input
              type="text"
              value={semester}
              onChange={(e) => setSemester(e.target.value)}
              className="px-3 py-2 rounded-lg bg-[#0A0F1E] border border-slate-800 text-xs text-slate-100"
            />
            <input
              type="number"
              min={1}
              max={10}
              value={credits}
              onChange={(e) => setCredits(Number(e.target.value))}
              className="px-3 py-2 rounded-lg bg-[#0A0F1E] border border-slate-800 text-xs text-slate-100 font-mono"
            />
            <select
              value={difficulty}
              onChange={(e) => setDifficulty(e.target.value as 'easy' | 'medium' | 'hard')}
              className="px-3 py-2 rounded-lg bg-[#0A0F1E] border border-slate-800 text-xs text-slate-100"
            >
              <option value="easy">Easy</option>
              <option value="medium">Medium</option>
              <option value="hard">Hard</option>
            </select>
          </div>
          <input
            type="text"
            value={description}
            onChange={(e) => setDescription(e.target.value)}
            placeholder="Syllabus overview..."
            className="w-full px-3 py-2 rounded-lg bg-[#0A0F1E] border border-slate-800 text-xs text-slate-100"
          />
          <button
            type="submit"
            className="w-full py-2.5 rounded-lg bg-blue-600 hover:bg-blue-500 text-xs font-medium text-white"
          >
            Add Subject
          </button>
        </form>

        {/* Moderate Announcements & System Activity */}
        <div className="lg:col-span-7 space-y-5">
          <section className="bg-[#111827] border border-slate-800/90 rounded-xl p-5 space-y-3">
            <div className="flex items-center gap-2">
              <Shield className="w-4 h-4 text-blue-400" />
              <h3 className="font-display text-sm font-semibold text-slate-100">
                Moderate Announcements ({data?.announcements.length ?? 0})
              </h3>
            </div>
            <div className="divide-y divide-slate-800/80 max-h-48 overflow-y-auto">
              {(data?.announcements ?? []).map((a) => (
                <div key={a.id} className="py-2.5 flex items-start justify-between gap-3 text-xs">
                  <div>
                    <p className="font-medium text-slate-100">{a.title}</p>
                    <p className="text-[11px] text-slate-400 line-clamp-1">{a.body}</p>
                  </div>
                  <button
                    type="button"
                    onClick={() => void handleDeleteAnnouncement(a.id)}
                    className="text-slate-500 hover:text-rose-400 shrink-0"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </div>
              ))}
            </div>
          </section>

          <section className="bg-[#111827] border border-slate-800/90 rounded-xl p-5 space-y-3">
            <div className="flex items-center gap-2">
              <Activity className="w-4 h-4 text-violet-400" />
              <h3 className="font-display text-sm font-semibold text-slate-100">
                Platform Activity Audit Log
              </h3>
            </div>
            <div className="divide-y divide-slate-800/80 max-h-56 overflow-y-auto">
              {(data?.recentActivity ?? []).slice(0, 12).map((act) => (
                <div key={act.id} className="py-2 flex items-center justify-between gap-3 text-xs">
                  <span className="text-slate-300 truncate">{act.summary}</span>
                  <span className="font-mono text-[11px] text-slate-500 shrink-0">
                    {act.actionType}
                  </span>
                </div>
              ))}
            </div>
          </section>
        </div>
      </div>
    </div>
  );
}
