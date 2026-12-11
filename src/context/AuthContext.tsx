import React, { createContext, useCallback, useContext, useEffect, useState } from 'react';
import {
  createUserWithEmailAndPassword,
  GoogleAuthProvider,
  onAuthStateChanged,
  signInWithEmailAndPassword,
  signInWithPopup,
  signOut,
  updateProfile,
  type User,
} from 'firebase/auth';
import { auth } from '../lib/firebase';
import { apiClient } from '../services/apiClient';
import type { AnnouncementItem, DbUser, EnrollmentItem, SubjectItem } from '../types';

interface AuthContextValue {
  firebaseUser: User | null;
  authReady: boolean;
  dbUser: DbUser | null;
  enrollments: EnrollmentItem[];
  subjects: SubjectItem[];
  announcements: AnnouncementItem[];
  contextLoading: boolean;
  authError: string | null;
  clearAuthError: () => void;
  signInWithGoogle: () => Promise<void>;
  signInWithEmail: (email: string, password: string) => Promise<void>;
  registerWithEmail: (input: {
    displayName: string;
    email: string;
    password: string;
    branch: string;
    semester: string;
  }) => Promise<void>;
  logout: () => Promise<void>;
  refreshContext: () => Promise<void>;
  seedDemoWorkspace: () => Promise<void>;
}

const AuthContext = createContext<AuthContextValue | null>(null);

function mapAuthError(err: unknown): string {
  const code = (err as { code?: string })?.code ?? '';
  switch (code) {
    case 'auth/popup-closed-by-user':
      return 'Sign-in popup was closed before completing authentication.';
    case 'auth/operation-not-allowed':
      return 'Email/Password sign-in is disabled in Firebase Console. Use Google Sign-In or enable Email/Password.';
    case 'auth/invalid-credential':
    case 'auth/wrong-password':
    case 'auth/user-not-found':
      return 'Invalid email or password.';
    case 'auth/email-already-in-use':
      return 'An account with this email already exists. Please sign in instead.';
    case 'auth/weak-password':
      return 'Password must be at least 6 characters.';
    case 'auth/too-many-requests':
      return 'Too many attempts. Please try again shortly.';
    default:
      return err instanceof Error ? err.message : 'Authentication failed.';
  }
}

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const [firebaseUser, setFirebaseUser] = useState<User | null>(null);
  const [authReady, setAuthReady] = useState(false);
  const [dbUser, setDbUser] = useState<DbUser | null>(null);
  const [enrollments, setEnrollments] = useState<EnrollmentItem[]>([]);
  const [subjects, setSubjects] = useState<SubjectItem[]>([]);
  const [announcements, setAnnouncements] = useState<AnnouncementItem[]>([]);
  const [contextLoading, setContextLoading] = useState(false);
  const [authError, setAuthError] = useState<string | null>(null);

  const hydrateFromBackend = useCallback(async () => {
    if (!auth.currentUser) return;
    setContextLoading(true);
    try {
      const data = await apiClient.getMe();
      setDbUser(data.user);
      setEnrollments(data.enrollments);
      setSubjects(data.subjects);
      setAnnouncements(data.announcements);
    } catch (err) {
      console.error('Failed to hydrate StudySync user context:', err);
      setAuthError(err instanceof Error ? err.message : 'Failed to connect to StudySync API.');
    } finally {
      setContextLoading(false);
    }
  }, []);

  useEffect(() => {
    const unsubscribe = onAuthStateChanged(auth, async (user) => {
      setFirebaseUser(user);
      setAuthReady(true);
      if (user) {
        await hydrateFromBackend();
      } else {
        setDbUser(null);
        setEnrollments([]);
        setSubjects([]);
        setAnnouncements([]);
      }
    });
    return unsubscribe;
  }, [hydrateFromBackend]);

  const signInWithGoogle = async () => {
    setAuthError(null);
    try {
      const provider = new GoogleAuthProvider();
      provider.setCustomParameters({ prompt: 'select_account' });
      await signInWithPopup(auth, provider);
    } catch (err) {
      setAuthError(mapAuthError(err));
      throw err;
    }
  };

  const signInWithEmail = async (email: string, password: string) => {
    setAuthError(null);
    try {
      await signInWithEmailAndPassword(auth, email.trim(), password);
    } catch (err) {
      const msg = mapAuthError(err);
      setAuthError(msg);
      throw new Error(msg);
    }
  };

  const registerWithEmail = async (input: {
    displayName: string;
    email: string;
    password: string;
    branch: string;
    semester: string;
  }) => {
    setAuthError(null);
    try {
      const cred = await createUserWithEmailAndPassword(
        auth,
        input.email.trim(),
        input.password
      );
      await updateProfile(cred.user, { displayName: input.displayName.trim() });
      // Ensure DB row is created and updated with branch/semester
      await apiClient.getMe();
      await apiClient.updateProfile({
        displayName: input.displayName.trim(),
        branch: input.branch.trim() || 'B.Tech CSE (Data Science)',
        semester: input.semester || 'Semester 6',
        college: 'Institute of Engineering & Technology',
        dailyStudyGoalHours: 4,
      });
      await hydrateFromBackend();
    } catch (err) {
      const msg = mapAuthError(err);
      setAuthError(msg);
      throw new Error(msg);
    }
  };

  const logout = async () => {
    setAuthError(null);
    await signOut(auth);
    setDbUser(null);
  };

  const seedDemoWorkspace = async () => {
    await apiClient.seedDemo();
    await hydrateFromBackend();
  };

  return (
    <AuthContext.Provider
      value={{
        firebaseUser,
        authReady,
        dbUser,
        enrollments,
        subjects,
        announcements,
        contextLoading,
        authError,
        clearAuthError: () => setAuthError(null),
        signInWithGoogle,
        signInWithEmail,
        registerWithEmail,
        logout,
        refreshContext: hydrateFromBackend,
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
