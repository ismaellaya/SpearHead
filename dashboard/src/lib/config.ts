export const API_URL = process.env.NEXT_PUBLIC_API_URL || 'http://localhost:8000';

/** API key sent as X-Api-Key header on all backend requests. Empty string = no auth (local dev). */
export const API_KEY = process.env.NEXT_PUBLIC_API_KEY || '';

/** Returns the standard auth headers object. Includes X-Api-Key only when a key is configured. */
export function apiHeaders(extra: Record<string, string> = {}): Record<string, string> {
  const headers: Record<string, string> = { 'Content-Type': 'application/json', ...extra };
  if (API_KEY) headers['X-Api-Key'] = API_KEY;
  return headers;
}

/** Returns minimal headers (no Content-Type) with auth — for GET requests / DELETE. */
export function authHeaders(): Record<string, string> {
  if (!API_KEY) return {};
  return { 'X-Api-Key': API_KEY };
}

// Debounce: only fire one spear:unauthorized toast per 5s window.
let _lastUnauthorizedAt = 0;

/**
 * Drop-in replacement for fetch that:
 * - Automatically injects X-Api-Key on every request.
 * - Dispatches a `spear:unauthorized` DOM event on 401 so the app can
 *   show a single clear error message instead of silently failing.
 */
export async function apiFetch(url: string, options: RequestInit = {}): Promise<Response> {
  const callerHeaders = (options.headers as Record<string, string>) ?? {};
  const merged: RequestInit = {
    ...options,
    headers: API_KEY ? { 'X-Api-Key': API_KEY, ...callerHeaders } : callerHeaders,
  };

  const res = await fetch(url, merged);

  if (res.status === 401 && typeof window !== 'undefined') {
    const now = Date.now();
    if (now - _lastUnauthorizedAt > 5000) {
      _lastUnauthorizedAt = now;
      window.dispatchEvent(new CustomEvent('spear:unauthorized'));
    }
  }

  return res;
}

export const COLORS = {
  spearRed: '#ff4444',
  amber: '#ffaa00',
  neonGreen: '#00ff88',
  neonCyan: '#00ffcc',
  purple: '#aa66ff',
  threat: {
    high: '#ff4444',
    medium: '#ffaa00',
    low: '#00ff88',
    clear: '#86868b',
  },
};
