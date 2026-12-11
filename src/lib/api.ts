import { getOrCreateGuestId, sanitizeHttpsPhotoUrl } from './guestSession';

const viteEnv = ((import.meta as unknown as { env?: Record<string, string | undefined> }).env ??
  {}) as Record<string, string | undefined>;

export const apiBaseUrl = (viteEnv.VITE_API_BASE_URL || '')
  .trim()
  .replace(/[\s,;{}]+$/g, '')
  .replace(/^["'`]+|["'`]+$/g, '')
  .replace(/\/+$/, '')
  .replace(/\/api$/i, '')
  .replace(/\/+$/, '');

export { sanitizeHttpsPhotoUrl };

export class ApiError extends Error {
  status: number;
  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}

export async function apiFetch<T>(url: string, options: RequestInit = {}): Promise<T> {
  const headers = new Headers(options.headers);
  headers.set('X-Guest-Id', getOrCreateGuestId());

  if (!(options.body instanceof FormData) && !headers.has('Content-Type')) {
    headers.set('Content-Type', 'application/json');
  }

  const targetUrl = apiBaseUrl && url.startsWith('/') ? `${apiBaseUrl}${url}` : url;
  const res = await fetch(targetUrl, {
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
    const parsedError = (parsed as { error?: string } | null)?.error;
    const errMsg =
      parsedError ||
      (res.status === 404
        ? `API route not found (${url}) [404]. Ensure the backend API server is running or deployed.`
        : `Request failed (${res.status})`);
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

export const authFetch = apiFetch;
export const authorizedFetch = apiFetch;
