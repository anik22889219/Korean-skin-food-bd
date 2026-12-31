import { auth } from './firebase';

export function getApiBaseUrl(): string {
  const raw =
    typeof import.meta !== 'undefined' && (import.meta as any)?.env?.VITE_API_BASE_URL
      ? String((import.meta as any).env.VITE_API_BASE_URL)
      : '';
  return raw.trim().replace(/\/+$/, '');
}

export function resolveApiUrl(url: string): string {
  if (!url || /^https?:\/\//i.test(url)) return url;
  const baseUrl = getApiBaseUrl();
  if (baseUrl && url.startsWith('/')) {
    return `${baseUrl}${url}`;
  }
  return url;
}

export async function apiFetch(url: string, init: RequestInit = {}): Promise<Response> {
  return fetch(resolveApiUrl(url), init);
}

/**
 * Returns request headers populated with the Firebase ID Bearer token if the user is authenticated.
 */
export async function getAuthHeaders(extraHeaders: Record<string, string> = {}): Promise<Record<string, string>> {
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    ...extraHeaders
  };

  try {
    const user = auth.currentUser;
    if (user) {
      const token = await user.getIdToken();
      if (token) {
        headers['Authorization'] = `Bearer ${token}`;
      }
    }
  } catch (error) {
    console.warn('[apiClient] Failed to acquire Firebase Auth ID token:', error);
  }

  return headers;
}

/**
 * Enhanced fetch wrapper that automatically injects the Firebase Authorization Bearer token
 * and routes relative /api/* paths to VITE_API_BASE_URL (e.g., Render backend) when configured.
 */
export async function authFetch(url: string, init: RequestInit = {}): Promise<Response> {
  const customHeaders = (init.headers as Record<string, string>) || {};
  const authHeaders = await getAuthHeaders(customHeaders);

  return fetch(resolveApiUrl(url), {
    ...init,
    headers: authHeaders
  });
}
