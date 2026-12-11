import { initializeApp } from 'firebase/app';
import { getAuth } from 'firebase/auth';
import firebaseConfig from '../../firebase-applet-config.json';

const app = initializeApp(firebaseConfig);
export const auth = getAuth(app);

export class ApiError extends Error {
  status: number;
  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}

export async function authFetch<T>(
  url: string,
  options: RequestInit = {}
): Promise<T> {
  const currentUser = auth.currentUser;
  if (!currentUser) {
    throw new ApiError(401, 'Not authenticated.');
  }

  const token = await currentUser.getIdToken();
  const headers = new Headers(options.headers);
  headers.set('Authorization', `Bearer ${token}`);

  if (!(options.body instanceof FormData) && !headers.has('Content-Type')) {
    headers.set('Content-Type', 'application/json');
  }

  const res = await fetch(url, {
    ...options,
    headers,
  });

  const text = await res.text();
  let parsed: unknown = null;
  if (text.trim()) {
    try {
      parsed = JSON.parse(text);
    } catch {
      parsed = null;
    }
  }

  if (!res.ok) {
    const errMsg =
      (parsed as { error?: string } | null)?.error ||
      `Request failed (${res.status})`;
    throw new ApiError(res.status, errMsg);
  }

  if (parsed === null || typeof parsed !== 'object') {
    throw new ApiError(
      502,
      'The AI service took too long or returned an unexpected response. Please retry.'
    );
  }

  return parsed as T;
}
