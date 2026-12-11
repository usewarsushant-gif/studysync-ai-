import React, { useCallback, useEffect, useState } from 'react';
import { NavLink, Outlet, useLocation } from 'react-router-dom';
import {
  Award,
  BarChart3,
  Bell,
  BookOpen,
  BrainCircuit,
  Briefcase,
  CalendarCheck,
  CalendarDays,
  CheckSquare,
  ChevronLeft,
  ChevronRight,
  ClipboardCheck,
  Code2,
  ExternalLink,
  FileSearch,
  FileText,
  GraduationCap,
  LayoutDashboard,
  Menu,
  Mic,
  Settings2,
  Shield,
  UserCircle,
  Users,
  Workflow,
  X,
} from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { sanitizeHttpsPhotoUrl } from '../lib/guestSession';
import { apiClient } from '../services/apiClient';
import type { NotificationItem } from '../types';
import { NotificationDrawer } from './NotificationDrawer';

interface NavEntry {
  to: string;
  label: string;
  icon: React.ComponentType<{ className?: string }>;
}

const CORE_LEARNING_NAV: NavEntry[] = [
  { to: '/', label: 'Dashboard', icon: LayoutDashboard },
  { to: '/rag', label: 'AI RAG Assistant', icon: FileSearch },
  { to: '/pdf-intelligence', label: 'PDF Intelligence', icon: FileText },
  { to: '/coding', label: 'AI Coding Assistant', icon: Code2 },
  { to: '/voice', label: 'Voice Assistant', icon: Mic },
  { to: '/quizzes', label: 'Smart Quizzes', icon: BookOpen },
  { to: '/exam-prep', label: 'Exam Preparation', icon: ClipboardCheck },
];

const PLANNING_GROWTH_NAV: NavEntry[] = [
  { to: '/planner', label: 'Study Planner', icon: CalendarDays },
  { to: '/adaptive', label: 'Adaptive Engine', icon: BrainCircuit },
  { to: '/attendance', label: 'Attendance', icon: CalendarCheck },
  { to: '/tasks', label: 'Tasks & Deadlines', icon: CheckSquare },
  { to: '/career', label: 'Career & Resume', icon: Briefcase },
  { to: '/achievements', label: 'Achievements', icon: Award },
  { to: '/automation', label: 'Automation Center', icon: Workflow },
  { to: '/analytics', label: 'Progress Analytics', icon: BarChart3 },
];

const ROUTE_TITLES: Record<string, string> = {
  '/': 'Academic Dashboard',
  '/rag': 'AI RAG Knowledge Assistant',
  '/pdf-intelligence': 'AI PDF Intelligence',
  '/coding': 'AI Coding Assistant',
  '/voice': 'AI Voice Assistant',
  '/quizzes': 'Smart Quiz Generator',
  '/exam-prep': 'AI Exam Preparation Mode',
  '/planner': 'Intelligent Study Planner',
  '/adaptive': 'Adaptive Learning Engine',
  '/attendance': 'Smart Attendance Management',
  '/tasks': 'Smart Tasks & Assignments',
  '/career': 'AI Career & Resume Assistant',
  '/achievements': 'Achievements & Learning Streaks',
  '/automation': 'Intelligent Automation Center',
  '/analytics': 'Academic Performance Analytics',
  '/faculty': 'Faculty Academic Portal',
  '/admin': 'Administrator Control Panel',
  '/profile': 'Guest Profile & Subjects',
};

export function Layout() {
  const {
    dbUser,
    guestPrefs,
    enrollments,
    updateSidebarPreference,
    recordModuleVisit,
  } = useAuth();
  const location = useLocation();
  const [collapsed, setCollapsed] = useState(guestPrefs.sidebarCollapsed);
  const [mobileOpen, setMobileOpen] = useState(false);
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [notifications, setNotifications] = useState<NotificationItem[]>([]);

  const loadNotifications = useCallback(async () => {
    try {
      const res = await apiClient.listNotifications();
      setNotifications(res.notifications);
    } catch {
      // ignore transient
    }
  }, []);

  useEffect(() => {
    void loadNotifications();
    recordModuleVisit(location.pathname);
  }, [loadNotifications, location.pathname, recordModuleVisit]);

  const unreadCount = notifications.filter((n) => !n.isRead).length;
  const pageTitle = ROUTE_TITLES[location.pathname] ?? 'StudySync AI';

  const role = dbUser?.roleName ?? 'student';
  const showFaculty = role === 'faculty' || role === 'admin';
  const showAdmin = role === 'admin';
  const avatarUrl = sanitizeHttpsPhotoUrl(guestPrefs.photoURL);
  const displayName = dbUser?.displayName || guestPrefs.displayName || 'Guest Student';

  const toggleCollapsed = () => {
    const next = !collapsed;
    setCollapsed(next);
    updateSidebarPreference(next);
  };

  const renderNavLink = (item: NavEntry, onClick?: () => void) => {
    const Icon = item.icon;
    return (
      <NavLink
        key={item.to}
        to={item.to}
        end={item.to === '/'}
        onClick={onClick}
        title={collapsed ? item.label : undefined}
        className={({ isActive }) =>
          `flex items-center gap-3 px-3 py-2.5 rounded-lg text-sm font-medium transition-colors whitespace-nowrap ${
            isActive
              ? 'bg-blue-600/15 text-blue-400 border border-blue-500/30'
              : 'text-slate-400 hover:text-slate-100 hover:bg-slate-800/60 border border-transparent'
          } ${collapsed ? 'justify-center px-2' : ''}`
        }
      >
        <Icon className="w-4 h-4 shrink-0" />
        {!collapsed && <span className="truncate">{item.label}</span>}
      </NavLink>
    );
  };

  const sidebarInner = (isMobile: boolean) => (
    <div
      className={`h-full flex flex-col bg-[#0D152B] border-r border-slate-800/90 transition-all duration-200 ${
        !isMobile && collapsed ? 'w-[72px]' : 'w-64'
      }`}
    >
      <div className="h-16 px-4 flex items-center justify-between border-b border-slate-800/80 shrink-0">
        <div className="flex items-center gap-2.5 min-w-0">
          <div className="w-8 h-8 rounded-lg bg-blue-600/15 border border-blue-500/30 flex items-center justify-center text-blue-400 shrink-0">
            <GraduationCap className="w-4 h-4" />
          </div>
          {(!collapsed || isMobile) && (
            <span className="font-display text-base font-semibold tracking-tight text-slate-100 whitespace-nowrap truncate">
              StudySync AI
            </span>
          )}
        </div>
        {isMobile ? (
          <button
            type="button"
            onClick={() => setMobileOpen(false)}
            aria-label="Close navigation menu"
            className="p-1.5 rounded-md text-slate-400 hover:text-slate-100 hover:bg-slate-800"
          >
            <X className="w-4 h-4" />
          </button>
        ) : (
          <button
            type="button"
            onClick={toggleCollapsed}
            aria-label={collapsed ? 'Expand sidebar' : 'Collapse sidebar'}
            className="p-1.5 rounded-md text-slate-400 hover:text-slate-100 hover:bg-slate-800"
          >
            {collapsed ? <ChevronRight className="w-4 h-4" /> : <ChevronLeft className="w-4 h-4" />}
          </button>
        )}
      </div>

      <nav className="flex-1 px-2.5 py-4 space-y-1 overflow-y-auto" aria-label="Main Navigation">
        {(!collapsed || isMobile) && (
          <p className="px-3 pb-1 text-[11px] font-medium uppercase tracking-wider text-slate-500">
            AI Learning
          </p>
        )}
        {CORE_LEARNING_NAV.map((item) =>
          renderNavLink(item, isMobile ? () => setMobileOpen(false) : undefined)
        )}

        <div className="pt-4">
          {(!collapsed || isMobile) && (
            <p className="px-3 pb-1 text-[11px] font-medium uppercase tracking-wider text-slate-500">
              Planning &amp; Growth
            </p>
          )}
          {PLANNING_GROWTH_NAV.map((item) =>
            renderNavLink(item, isMobile ? () => setMobileOpen(false) : undefined)
          )}
        </div>

        {(showFaculty || showAdmin) && (
          <div className="pt-4">
            {(!collapsed || isMobile) && (
              <p className="px-3 pb-1 text-[11px] font-medium uppercase tracking-wider text-slate-500">
                Governance
              </p>
            )}
            {showFaculty &&
              renderNavLink(
                { to: '/faculty', label: 'Faculty Panel', icon: Users },
                isMobile ? () => setMobileOpen(false) : undefined
              )}
            {showAdmin &&
              renderNavLink(
                { to: '/admin', label: 'Admin Panel', icon: Shield },
                isMobile ? () => setMobileOpen(false) : undefined
              )}
          </div>
        )}

        <div className="pt-4">
          {renderNavLink(
            { to: '/profile', label: 'Guest Profile & Subjects', icon: UserCircle },
            isMobile ? () => setMobileOpen(false) : undefined
          )}
        </div>
      </nav>

      <div className="p-3 border-t border-slate-800/80 space-y-3 shrink-0">
        {(!collapsed || isMobile) && (
          <div className="px-1 min-w-0 flex items-center gap-2.5">
            {avatarUrl ? (
              <img
                src={avatarUrl}
                alt={displayName}
                referrerPolicy="no-referrer"
                className="w-8 h-8 rounded-full object-cover border border-blue-500/40 shrink-0"
              />
            ) : (
              <div className="w-8 h-8 rounded-full bg-blue-600/20 border border-blue-500/40 flex items-center justify-center text-[11px] font-semibold text-blue-300 shrink-0">
                {displayName.slice(0, 1).toUpperCase()}
              </div>
            )}
            <div className="min-w-0">
              <p className="text-xs font-semibold text-slate-200 truncate">{displayName}</p>
              <p className="text-[11px] text-slate-400 truncate mt-0.5">
                Guest Mode · {enrollments.length} subjects
              </p>
            </div>
          </div>
        )}
        <NavLink
          to="/profile"
          onClick={isMobile ? () => setMobileOpen(false) : undefined}
          title="Guest Settings"
          className="w-full flex items-center justify-center gap-2 px-3 py-2 rounded-lg text-xs font-medium text-slate-300 bg-[#111827] hover:bg-slate-800 border border-slate-800 transition-colors whitespace-nowrap"
        >
          <Settings2 className="w-3.5 h-3.5 shrink-0" />
          {(!collapsed || isMobile) && <span>Guest Settings</span>}
        </NavLink>
      </div>
    </div>
  );

  return (
    <div className="min-h-screen bg-[#0A0F1E] text-slate-100 flex">
      {/* Desktop Sidebar */}
      <aside className="hidden lg:block shrink-0 h-screen sticky top-0">
        {sidebarInner(false)}
      </aside>

      {/* Mobile Drawer */}
      {mobileOpen && (
        <div className="lg:hidden fixed inset-0 z-50 flex">
          <div
            className="fixed inset-0 bg-black/60"
            onClick={() => setMobileOpen(false)}
            aria-hidden="true"
          />
          <div className="relative z-10 h-full">{sidebarInner(true)}</div>
        </div>
      )}

      <div className="flex-1 min-w-0 flex flex-col">
        <header className="h-16 px-4 sm:px-6 lg:px-8 border-b border-slate-800/80 bg-[#0A0F1E]/95 backdrop-blur flex items-center justify-between gap-4 sticky top-0 z-30">
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              onClick={() => setMobileOpen(true)}
              aria-label="Open navigation menu"
              className="lg:hidden p-2 rounded-lg text-slate-300 hover:text-white hover:bg-slate-800/80 border border-slate-800"
            >
              <Menu className="w-4 h-4" />
            </button>
            <div className="flex items-center gap-2 text-sm min-w-0">
              <span className="text-slate-500 hidden sm:inline">StudySync AI</span>
              <span className="text-slate-600 hidden sm:inline" aria-hidden="true">
                /
              </span>
              <h1 className="font-display font-semibold text-slate-100 truncate">
                {pageTitle}
              </h1>
            </div>
          </div>

          <div className="flex items-center gap-3 shrink-0">
            <a
              href="/api/docs"
              target="_blank"
              rel="noreferrer"
              className="hidden sm:inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg border border-slate-800 hover:border-slate-700 text-xs text-slate-400 hover:text-slate-200 transition-colors"
            >
              <span>API Docs</span>
              <ExternalLink className="w-3 h-3" />
            </a>

            <button
              type="button"
              onClick={() => setDrawerOpen(true)}
              aria-label="Open notification center"
              className="relative inline-flex items-center gap-2 px-3 py-1.5 rounded-lg bg-[#111827] hover:bg-slate-800 border border-slate-800 text-xs font-medium text-slate-200 transition-colors"
            >
              <Bell className="w-4 h-4 text-blue-400" />
              <span className="hidden sm:inline">Alerts</span>
              {unreadCount > 0 && (
                <span className="px-1.5 py-0.5 rounded bg-blue-600 text-[11px] font-mono tabular-nums text-white leading-none">
                  {unreadCount}
                </span>
              )}
            </button>

            <span className="hidden md:inline text-xs text-blue-300 pl-2 border-l border-slate-800">
              Guest Mode
            </span>
          </div>
        </header>

        <main className="flex-1 p-4 sm:p-6 lg:p-8 max-w-[1440px] w-full mx-auto">
          <Outlet />
        </main>
      </div>

      <NotificationDrawer
        open={drawerOpen}
        onClose={() => setDrawerOpen(false)}
        notifications={notifications}
        onMarkRead={async (id) => {
          await apiClient.markNotificationRead(id);
          await loadNotifications();
        }}
        onMarkAllRead={async () => {
          await apiClient.markAllNotificationsRead();
          await loadNotifications();
        }}
        onRunAutomation={async () => {
          const res = await apiClient.runAutomation();
          await loadNotifications();
          return res.createdCount;
        }}
      />
    </div>
  );
}
