import React, { useCallback, useEffect, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  Circle,
  ClipboardList,
  Plus,
  Trash2,
} from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { apiClient } from '../services/apiClient';
import type { AssignmentItem, TaskItem } from '../types';

export function TasksPage() {
  const { subjects } = useAuth();
  const [tasks, setTasks] = useState<TaskItem[]>([]);
  const [assignments, setAssignments] = useState<AssignmentItem[]>([]);
  const [title, setTitle] = useState('');
  const [subjectName, setSubjectName] = useState('Database Management Systems');
  const [dueDate, setDueDate] = useState(
    new Date(Date.now() + 2 * 86400000).toISOString().slice(0, 10)
  );
  const [priority, setPriority] = useState<'low' | 'medium' | 'high'>('medium');
  const [description, setDescription] = useState('');
  const [statusFilter, setStatusFilter] = useState<'all' | 'pending' | 'completed'>('all');
  const [subjectFilter, setSubjectFilter] = useState('all');
  const [error, setError] = useState<string | null>(null);

  const loadData = useCallback(async () => {
    try {
      const [tRes, aRes] = await Promise.all([
        apiClient.listTasks(),
        apiClient.listAssignments(),
      ]);
      setTasks(tRes.tasks);
      setAssignments(aRes.assignments);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load tasks.');
    }
  }, []);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!title.trim()) return;
    setError(null);
    const subj = subjects.find((s) => s.name === subjectName);
    try {
      const res = await apiClient.createTask({
        title: title.trim(),
        subjectId: subj?.id ?? null,
        subjectName,
        description: description.trim(),
        dueDate,
        priority,
      });
      setTasks((prev) => [...prev, res.task]);
      setTitle('');
      setDescription('');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to create task.');
    }
  };

  const handleToggle = async (task: TaskItem) => {
    const nextStatus = task.status === 'pending' ? 'completed' : 'pending';
    const res = await apiClient.updateTask(task.id, { status: nextStatus });
    setTasks((prev) => prev.map((t) => (t.id === task.id ? res.task : t)));
  };

  const handleDelete = async (taskId: number) => {
    await apiClient.deleteTask(taskId);
    setTasks((prev) => prev.filter((t) => t.id !== taskId));
  };

  const cutoff = new Date(Date.now() + 2 * 86400000).toISOString().slice(0, 10);
  const urgentCount = tasks.filter((t) => t.status === 'pending' && t.dueDate <= cutoff).length;

  const filtered = tasks.filter((t) => {
    if (statusFilter !== 'all' && t.status !== statusFilter) return false;
    if (subjectFilter !== 'all' && t.subjectName !== subjectFilter) return false;
    return true;
  });

  return (
    <div className="space-y-6">
      {urgentCount > 0 && (
        <div className="p-4 rounded-xl bg-amber-500/10 border border-amber-500/30 flex items-center gap-3 text-xs text-amber-200">
          <AlertTriangle className="w-4 h-4 text-amber-400 shrink-0" />
          <span>
            Deadline Alert: You have <strong className="font-mono">{urgentCount}</strong> pending task(s) due within 48 hours or overdue.
          </span>
        </div>
      )}

      {error && (
        <div className="p-3 rounded-lg bg-red-950/50 border border-red-900/70 text-xs text-red-300">
          {error}
        </div>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        {/* Left: Add Task + Faculty Assignments */}
        <div className="lg:col-span-4 space-y-5">
          <form
            onSubmit={handleCreate}
            className="bg-[#111827] border border-slate-800/90 rounded-xl p-5 space-y-3.5"
          >
            <div className="flex items-center gap-2">
              <Plus className="w-4 h-4 text-blue-400" />
              <h2 className="font-display text-sm font-semibold text-slate-100">
                Add Academic Task
              </h2>
            </div>

            <input
              type="text"
              required
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder="Assignment or revision task title"
              className="w-full px-3 py-2 rounded-lg bg-[#0A0F1E] border border-slate-800 text-xs text-slate-100"
            />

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
              <option value="General">General</option>
            </select>

            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block text-[11px] text-slate-400 mb-1">Due Date</label>
                <input
                  type="date"
                  required
                  value={dueDate}
                  onChange={(e) => setDueDate(e.target.value)}
                  className="w-full px-2.5 py-2 rounded-lg bg-[#0A0F1E] border border-slate-800 text-xs text-slate-100 font-mono"
                />
              </div>
              <div>
                <label className="block text-[11px] text-slate-400 mb-1">Priority</label>
                <select
                  value={priority}
                  onChange={(e) => setPriority(e.target.value as 'low' | 'medium' | 'high')}
                  className="w-full px-2.5 py-2 rounded-lg bg-[#0A0F1E] border border-slate-800 text-xs text-slate-100"
                >
                  <option value="high">High</option>
                  <option value="medium">Medium</option>
                  <option value="low">Low</option>
                </select>
              </div>
            </div>

            <textarea
              rows={2}
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              placeholder="Notes or submission instructions..."
              className="w-full px-3 py-2 rounded-lg bg-[#0A0F1E] border border-slate-800 text-xs text-slate-100"
            />

            <button
              type="submit"
              className="w-full px-4 py-2.5 rounded-lg bg-blue-600 hover:bg-blue-500 text-xs font-medium text-white"
            >
              Save Task
            </button>
          </form>

          <section className="bg-[#111827] border border-slate-800/90 rounded-xl p-5 space-y-3">
            <div className="flex items-center gap-2">
              <ClipboardList className="w-4 h-4 text-violet-400" />
              <h3 className="font-display text-sm font-semibold text-slate-100">
                Faculty Published Assignments
              </h3>
            </div>
            {assignments.length === 0 ? (
              <p className="text-xs text-slate-500">No faculty assignments published yet.</p>
            ) : (
              <div className="space-y-2.5">
                {assignments.map((a) => (
                  <div key={a.id} className="p-3 rounded-lg bg-[#0A0F1E] border border-slate-800 text-xs">
                    <div className="flex items-center justify-between text-[11px] text-violet-300">
                      <span>{a.subjectCode}</span>
                      <span className="font-mono tabular-nums">{a.maxMarks} marks</span>
                    </div>
                    <p className="mt-1 font-medium text-slate-100">{a.title}</p>
                    <p className="mt-0.5 text-[11px] text-slate-400">Due {a.dueDate}</p>
                  </div>
                ))}
              </div>
            )}
          </section>
        </div>

        {/* Right: Task List */}
        <div className="lg:col-span-8 bg-[#111827] border border-slate-800/90 rounded-xl p-6 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3 pb-4 border-b border-slate-800">
            <h2 className="font-display text-base font-semibold text-slate-100">
              Task &amp; Deadline Tracker ({filtered.length})
            </h2>
            <div className="flex flex-wrap items-center gap-2">
              <select
                value={statusFilter}
                onChange={(e) => setStatusFilter(e.target.value as 'all' | 'pending' | 'completed')}
                className="px-2.5 py-1.5 rounded-lg bg-[#0A0F1E] border border-slate-800 text-xs text-slate-200"
              >
                <option value="all">All Status</option>
                <option value="pending">Pending</option>
                <option value="completed">Completed</option>
              </select>
              <select
                value={subjectFilter}
                onChange={(e) => setSubjectFilter(e.target.value)}
                className="px-2.5 py-1.5 rounded-lg bg-[#0A0F1E] border border-slate-800 text-xs text-slate-200"
              >
                <option value="all">All Subjects</option>
                {subjects.map((s) => (
                  <option key={s.id} value={s.name}>
                    {s.name}
                  </option>
                ))}
              </select>
            </div>
          </div>

          {filtered.length === 0 ? (
            <p className="py-16 text-center text-xs text-slate-500">
              No tasks match your filters.
            </p>
          ) : (
            <div className="divide-y divide-slate-800/80">
              {filtered.map((task) => (
                <div key={task.id} className="py-3.5 flex items-start justify-between gap-4">
                  <button
                    type="button"
                    onClick={() => void handleToggle(task)}
                    className="flex items-start gap-3 text-left min-w-0"
                  >
                    {task.status === 'completed' ? (
                      <CheckCircle2 className="w-4 h-4 text-emerald-400 mt-0.5 shrink-0" />
                    ) : (
                      <Circle className="w-4 h-4 text-slate-500 mt-0.5 shrink-0" />
                    )}
                    <div className="min-w-0">
                      <p
                        className={`text-sm font-medium ${
                          task.status === 'completed'
                            ? 'line-through text-slate-500'
                            : 'text-slate-100'
                        }`}
                      >
                        {task.title}
                      </p>
                      <p className="mt-0.5 text-xs text-slate-400">
                        {task.subjectName}
                        {task.description ? ` · ${task.description}` : ''}
                      </p>
                    </div>
                  </button>

                  <div className="flex items-center gap-3 shrink-0">
                    <span
                      className={`text-[11px] font-medium capitalize px-2 py-0.5 rounded ${
                        task.priority === 'high'
                          ? 'bg-rose-500/15 text-rose-300'
                          : task.priority === 'medium'
                          ? 'bg-amber-500/15 text-amber-300'
                          : 'bg-slate-800 text-slate-300'
                      }`}
                    >
                      {task.priority}
                    </span>
                    <span className="text-xs font-mono tabular-nums text-slate-400">
                      {task.dueDate}
                    </span>
                    <button
                      type="button"
                      onClick={() => void handleDelete(task.id)}
                      className="text-slate-500 hover:text-rose-400"
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
