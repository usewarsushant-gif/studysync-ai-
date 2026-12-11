const GUEST_ID_KEY = 'studysync_guest_id_v1';
const GUEST_PREFS_KEY = 'studysync_guest_prefs_v1';
const GUEST_ID_REGEX = /^[a-zA-Z0-9_-]{8,64}$/;

export interface GuestPreferences {
  displayName: string;
  branch: string;
  semester: string;
  college: string;
  dailyStudyGoalHours: number;
  photoURL: string;
  sidebarCollapsed: boolean;
  lastVisitedRoute: string;
  recentModules: string[];
  updatedAt: string;
}

const DEFAULT_GUEST_PREFS: GuestPreferences = {
  displayName: 'Guest Student',
  branch: 'B.Tech CSE (Data Science)',
  semester: 'Semester 6',
  college: 'StudySync Guest Workspace',
  dailyStudyGoalHours: 4,
  photoURL: '',
  sidebarCollapsed: false,
  lastVisitedRoute: '/',
  recentModules: [],
  updatedAt: '',
};

function generateGuestId(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return `guest_${crypto.randomUUID().replace(/-/g, '').slice(0, 24)}`;
  }
  return `guest_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 12)}`;
}

export function isValidGuestId(id: string | null | undefined): id is string {
  return typeof id === 'string' && GUEST_ID_REGEX.test(id.trim());
}

export function getOrCreateGuestId(): string {
  if (typeof window === 'undefined') {
    return 'guest_workspace_default';
  }
  try {
    const existing = window.localStorage.getItem(GUEST_ID_KEY);
    if (isValidGuestId(existing)) {
      return existing.trim();
    }
    const created = generateGuestId();
    window.localStorage.setItem(GUEST_ID_KEY, created);
    return created;
  } catch {
    return 'guest_workspace_default';
  }
}

export function sanitizeHttpsPhotoUrl(rawUrl?: string | null): string {
  const trimmed = (rawUrl || '').trim().slice(0, 500);
  if (!trimmed) return '';
  try {
    const parsed = new URL(trimmed);
    return parsed.protocol === 'https:' ? trimmed : '';
  } catch {
    return '';
  }
}

export function loadGuestPreferences(): GuestPreferences {
  if (typeof window === 'undefined') {
    return { ...DEFAULT_GUEST_PREFS };
  }
  try {
    const raw = window.localStorage.getItem(GUEST_PREFS_KEY);
    if (!raw) return { ...DEFAULT_GUEST_PREFS };
    const parsed = JSON.parse(raw) as Partial<GuestPreferences>;
    const goal = Number(parsed.dailyStudyGoalHours);
    return {
      displayName:
        typeof parsed.displayName === 'string' && parsed.displayName.trim()
          ? parsed.displayName.trim().slice(0, 100)
          : DEFAULT_GUEST_PREFS.displayName,
      branch:
        typeof parsed.branch === 'string' && parsed.branch.trim()
          ? parsed.branch.trim().slice(0, 100)
          : DEFAULT_GUEST_PREFS.branch,
      semester:
        typeof parsed.semester === 'string' && parsed.semester.trim()
          ? parsed.semester.trim().slice(0, 40)
          : DEFAULT_GUEST_PREFS.semester,
      college:
        typeof parsed.college === 'string'
          ? parsed.college.trim().slice(0, 150)
          : DEFAULT_GUEST_PREFS.college,
      dailyStudyGoalHours: Number.isFinite(goal)
        ? Math.max(0.5, Math.min(16, goal))
        : DEFAULT_GUEST_PREFS.dailyStudyGoalHours,
      photoURL: sanitizeHttpsPhotoUrl(parsed.photoURL),
      sidebarCollapsed: Boolean(parsed.sidebarCollapsed),
      lastVisitedRoute:
        typeof parsed.lastVisitedRoute === 'string' && parsed.lastVisitedRoute.startsWith('/')
          ? parsed.lastVisitedRoute.slice(0, 100)
          : '/',
      recentModules: Array.isArray(parsed.recentModules)
        ? parsed.recentModules
            .filter((item): item is string => typeof item === 'string' && item.startsWith('/'))
            .slice(0, 8)
        : [],
      updatedAt: typeof parsed.updatedAt === 'string' ? parsed.updatedAt : '',
    };
  } catch {
    return { ...DEFAULT_GUEST_PREFS };
  }
}

export function saveGuestPreferences(partial: Partial<GuestPreferences>): GuestPreferences {
  const current = loadGuestPreferences();
  const next: GuestPreferences = {
    ...current,
    ...partial,
    displayName:
      typeof partial.displayName === 'string'
        ? partial.displayName.trim().slice(0, 100) || DEFAULT_GUEST_PREFS.displayName
        : current.displayName,
    branch:
      typeof partial.branch === 'string'
        ? partial.branch.trim().slice(0, 100) || DEFAULT_GUEST_PREFS.branch
        : current.branch,
    semester:
      typeof partial.semester === 'string'
        ? partial.semester.trim().slice(0, 40) || DEFAULT_GUEST_PREFS.semester
        : current.semester,
    college:
      typeof partial.college === 'string'
        ? partial.college.trim().slice(0, 150)
        : current.college,
    dailyStudyGoalHours:
      partial.dailyStudyGoalHours !== undefined && Number.isFinite(Number(partial.dailyStudyGoalHours))
        ? Math.max(0.5, Math.min(16, Number(partial.dailyStudyGoalHours)))
        : current.dailyStudyGoalHours,
    photoURL:
      partial.photoURL !== undefined
        ? sanitizeHttpsPhotoUrl(partial.photoURL)
        : current.photoURL,
    updatedAt: new Date().toISOString(),
  };

  if (typeof window !== 'undefined') {
    try {
      window.localStorage.setItem(GUEST_PREFS_KEY, JSON.stringify(next));
    } catch {
      // Ignore storage quota errors cleanly
    }
  }
  return next;
}

export function resetGuestSession(): { guestId: string; preferences: GuestPreferences } {
  const freshId = generateGuestId();
  if (typeof window !== 'undefined') {
    try {
      window.localStorage.setItem(GUEST_ID_KEY, freshId);
      window.localStorage.removeItem(GUEST_PREFS_KEY);
    } catch {
      // Ignore storage errors cleanly
    }
  }
  return {
    guestId: freshId,
    preferences: { ...DEFAULT_GUEST_PREFS },
  };
}
