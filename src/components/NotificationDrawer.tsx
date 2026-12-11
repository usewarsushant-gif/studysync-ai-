import React, { useState } from 'react';
import { Bell, CheckCheck, Play, Sparkles, X } from 'lucide-react';
import type { NotificationItem } from '../types';

interface NotificationDrawerProps {
  open: boolean;
  onClose: () => void;
  notifications: NotificationItem[];
  onMarkRead: (id: number) => Promise<void>;
  onMarkAllRead: () => Promise<void>;
  onRunAutomation: () => Promise<number>;
}

const CATEGORY_LABELS: Record<string, string> = {
  all: 'All',
  deadline: 'Deadlines',
  study_plan: 'Study Plan',
  revision: 'Revision',
  weekly_summary: 'Weekly Summary',
};

export function NotificationDrawer({
  open,
  onClose,
  notifications,
  onMarkRead,
  onMarkAllRead,
  onRunAutomation,
}: NotificationDrawerProps) {
  const [filter, setFilter] = useState('all');
  const [running, setRunning] = useState(false);
  const [statusMsg, setStatusMsg] = useState<string | null>(null);

  if (!open) return null;

  const filtered =
    filter === 'all'
      ? notifications
      : notifications.filter((n) => n.category === filter);

  const unreadCount = notifications.filter((n) => !n.isRead).length;

  const handleRun = async () => {
    setRunning(true);
    setStatusMsg(null);
    try {
      const created = await onRunAutomation();
      setStatusMsg(
        created > 0
          ? `Automation engine generated ${created} new reminder(s).`
          : 'All automated reminders are up to date for today.'
      );
    } finally {
      setRunning(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex justify-end">
      <div
        className="fixed inset-0 bg-black/60 backdrop-blur-[1px]"
        onClick={onClose}
        aria-hidden="true"
      />
      <aside className="relative z-10 w-full max-w-md bg-[#0D152B] border-l border-slate-800 h-full flex flex-col">
        <div className="px-5 h-16 border-b border-slate-800 flex items-center justify-between gap-3 shrink-0">
          <div className="flex items-center gap-2.5">
            <Bell className="w-4 h-4 text-blue-400" />
            <h2 className="font-display text-sm font-semibold text-slate-100">
              Automation &amp; Notification Center
            </h2>
            {unreadCount > 0 && (
              <span className="text-xs font-mono tabular-nums text-blue-400">
                ({unreadCount} unread)
              </span>
            )}
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close notification center"
            className="p-1.5 rounded-md text-slate-400 hover:text-slate-100 hover:bg-slate-800"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="px-5 py-3 border-b border-slate-800/80 space-y-3 shrink-0 bg-[#111827]/60">
          <div className="flex items-center justify-between gap-2">
            <button
              type="button"
              disabled={running}
              onClick={() => void handleRun()}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-blue-600 hover:bg-blue-500 text-xs font-medium text-white transition-colors disabled:opacity-60"
            >
              <Play className="w-3.5 h-3.5" />
              <span>{running ? 'Running Engine...' : 'Run Automation Engine'}</span>
            </button>

            <button
              type="button"
              disabled={unreadCount === 0}
              onClick={() => void onMarkAllRead()}
              className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg border border-slate-700 hover:bg-slate-800 text-xs text-slate-300 disabled:opacity-40"
            >
              <CheckCheck className="w-3.5 h-3.5" />
              <span>Mark all read</span>
            </button>
          </div>

          {statusMsg && (
            <p className="text-xs text-emerald-400 flex items-center gap-1.5">
              <Sparkles className="w-3.5 h-3.5 shrink-0" />
              <span>{statusMsg}</span>
            </p>
          )}

          <div className="flex items-center gap-1.5 overflow-x-auto pb-0.5">
            {Object.entries(CATEGORY_LABELS).map(([key, label]) => (
              <button
                key={key}
                type="button"
                onClick={() => setFilter(key)}
                className={`px-2.5 py-1 rounded-md text-xs font-medium whitespace-nowrap transition-colors ${
                  filter === key
                    ? 'bg-blue-600/20 text-blue-300 border border-blue-500/40'
                    : 'text-slate-400 hover:text-slate-200 border border-transparent'
                }`}
              >
                {label}
              </button>
            ))}
          </div>
        </div>

        <div className="flex-1 overflow-y-auto divide-y divide-slate-800/80">
          {filtered.length === 0 ? (
            <div className="p-8 text-center text-xs text-slate-500">
              No notifications in this category yet. Click &ldquo;Run Automation Engine&rdquo; to scan deadlines, weak subjects, and today&rsquo;s study schedule.
            </div>
          ) : (
            filtered.map((n) => (
              <div
                key={n.id}
                className={`p-4 transition-colors ${
                  n.isRead ? 'bg-transparent' : 'bg-blue-950/20'
                }`}
              >
                <div className="flex items-start justify-between gap-3">
                  <div className="min-w-0">
                    <div className="flex items-center gap-2">
                      <span className="text-[11px] font-medium uppercase tracking-wider text-violet-400">
                        {CATEGORY_LABELS[n.category] ?? n.category}
                      </span>
                      {!n.isRead && (
                        <span className="text-[11px] font-medium text-blue-400">New</span>
                      )}
                    </div>
                    <h3 className="mt-1 text-sm font-medium text-slate-100">{n.title}</h3>
                    <p className="mt-1 text-xs text-slate-400 leading-relaxed">{n.message}</p>
                    <p className="mt-2 text-[11px] text-slate-500 tabular-nums">
                      {new Date(n.createdAt).toLocaleString()}
                    </p>
                  </div>
                  {!n.isRead && (
                    <button
                      type="button"
                      onClick={() => void onMarkRead(n.id)}
                      className="text-[11px] text-blue-400 hover:text-blue-300 shrink-0"
                    >
                      Mark read
                    </button>
                  )}
                </div>
              </div>
            ))
          )}
        </div>
      </aside>
    </div>
  );
}
