import React, { createContext, useCallback, useContext, useEffect, useState } from 'react';
import {
  getOrCreateGuestId,
  loadGuestPreferences,
  resetGuestSession,
  sanitizeHttpsPhotoUrl,
  saveGuestPreferences,
  type GuestPreferences,
} from '../lib/guestSession';
import { apiClient } from '../services/apiClient';
import type { AnnouncementItem, DbUser, EnrollmentItem, SubjectItem } from '../types';

interface AuthContextValue {
  guestId: string;
  guestPrefs: GuestPreferences;
  isGuestMode: true;
  dbUser: DbUser | null;
  enrollments: EnrollmentItem[];
  subjects: SubjectItem[];
  announcements: AnnouncementItem[];
  contextLoading: boolean;
  workspaceError: string | null;
  updateAccountProfile: (input: {
    displayName: string;
    photoURL?: string;
    branch: string;
    semester: string;
    college: string;
    dailyStudyGoalHours: number;
  }) => Promise<void>;
  updateSidebarPreference: (collapsed: boolean) => void;
  recordModuleVisit: (routePath: string) => void;
  resetGuestWorkspace: () => Promise<void>;
  refreshContext: () => Promise<void>;
  seedDemoWorkspace: () => Promise<void>;
}

const AuthContext = createContext<AuthContextValue | null>(null);

function buildInitialGuestUser(guestId: string, prefs: GuestPreferences): DbUser {
  return {
    id: 0,
    uid: guestId,
    email: `${guestId}@studysync.local`,
    displayName: prefs.displayName,
    roleName: 'student',
    branch: prefs.branch,
    semester: prefs.semester,
    college: prefs.college,
    dailyStudyGoalHours: prefs.dailyStudyGoalHours,
    isActive: true,
    seededDemo: false,
  };
}

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const [guestId, setGuestId] = useState<string>(() => getOrCreateGuestId());
  const [guestPrefs, setGuestPrefs] = useState<GuestPreferences>(() => loadGuestPreferences());
  const [dbUser, setDbUser] = useState<DbUser | null>(() =>
    buildInitialGuestUser(getOrCreateGuestId(), loadGuestPreferences())
  );
  const [enrollments, setEnrollments] = useState<EnrollmentItem[]>([]);
  const [subjects, setSubjects] = useState<SubjectItem[]>([]);
  const [announcements, setAnnouncements] = useState<AnnouncementItem[]>([]);
  const [contextLoading, setContextLoading] = useState(true);
  const [workspaceError, setWorkspaceError] = useState<string | null>(null);

  const hydrateWorkspace = useCallback(async () => {
    setContextLoading(true);
    setWorkspaceError(null);
    try {
      const data = await apiClient.getMe();
      setDbUser(data.user);
      setEnrollments(data.enrollments);
      setSubjects(data.subjects);
      setAnnouncements(data.announcements);
      setGuestPrefs((prev) =>
        saveGuestPreferences({
          displayName: data.user.displayName || prev.displayName,
          branch: data.user.branch || prev.branch,
          semester: data.user.semester || prev.semester,
          college: data.user.college ?? prev.college,
          dailyStudyGoalHours: data.user.dailyStudyGoalHours || prev.dailyStudyGoalHours,
        })
      );
    } catch (err) {
      console.error('Failed to hydrate StudySync guest workspace:', err);
      setWorkspaceError(
        err instanceof Error ? err.message : 'Failed to connect to StudySync API.'
      );
    } finally {
      setContextLoading(false);
    }
  }, []);

  useEffect(() => {
    void hydrateWorkspace();
  }, [hydrateWorkspace]);

  const updateAccountProfile = async (input: {
    displayName: string;
    photoURL?: string;
    branch: string;
    semester: string;
    college: string;
    dailyStudyGoalHours: number;
  }) => {
    const cleanPhoto = sanitizeHttpsPhotoUrl(input.photoURL);
    if (input.photoURL && input.photoURL.trim() && !cleanPhoto) {
      throw new Error('Profile photo URL must start with https://');
    }

    const updatedPrefs = saveGuestPreferences({
      displayName: input.displayName.trim(),
      photoURL: cleanPhoto,
      branch: input.branch.trim(),
      semester: input.semester.trim(),
      college: input.college.trim(),
      dailyStudyGoalHours: input.dailyStudyGoalHours,
    });
    setGuestPrefs(updatedPrefs);

    await apiClient.updateProfile({
      displayName: updatedPrefs.displayName,
      branch: updatedPrefs.branch,
      semester: updatedPrefs.semester,
      college: updatedPrefs.college,
      dailyStudyGoalHours: updatedPrefs.dailyStudyGoalHours,
    });

    await hydrateWorkspace();
  };

  const updateSidebarPreference = useCallback((collapsed: boolean) => {
    setGuestPrefs(saveGuestPreferences({ sidebarCollapsed: collapsed }));
  }, []);

  const recordModuleVisit = useCallback((routePath: string) => {
    setGuestPrefs((prev) => {
      const nextRecent = [
        routePath,
        ...prev.recentModules.filter((item) => item !== routePath),
      ].slice(0, 8);
      return saveGuestPreferences({
        lastVisitedRoute: routePath,
        recentModules: nextRecent,
      });
    });
  }, []);

  const resetGuestWorkspace = async () => {
    const prevGuestId = guestId;
    const reset = resetGuestSession();
    const { clearGuestWorkspaceData } = await import('../lib/guestStore');
    clearGuestWorkspaceData(prevGuestId);
    setGuestId(reset.guestId);
    setGuestPrefs(reset.preferences);
    setDbUser(buildInitialGuestUser(reset.guestId, reset.preferences));
    setEnrollments([]);
    setSubjects([]);
    setAnnouncements([]);
    await hydrateWorkspace();
  };

  const seedDemoWorkspace = async () => {
    await apiClient.seedDemo();
    await hydrateWorkspace();
  };

  return (
    <AuthContext.Provider
      value={{
        guestId,
        guestPrefs,
        isGuestMode: true,
        dbUser,
        enrollments,
        subjects,
        announcements,
        contextLoading,
        workspaceError,
        updateAccountProfile,
        updateSidebarPreference,
        recordModuleVisit,
        resetGuestWorkspace,
        refreshContext: hydrateWorkspace,
        seedDemoWorkspace,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth(): AuthContextValue {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth must be used within an AuthProvider');
  return ctx;
}
