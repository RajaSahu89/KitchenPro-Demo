// Development: the browser talks to the same origin (:5173/api) and Vite forwards /api to Express (:4000).
const API = import.meta.env.VITE_API_BASE_PATH || '';
let csrfToken = '';

export function setCsrfToken(token: string) {
  csrfToken = token;
}

async function ensureCsrf() {
  if (csrfToken) return;
  const response = await fetch(`${API}/api/auth/csrf`, { credentials: 'include' });
  if (!response.ok) throw new Error(friendlyStatus(response.status, 'Could not initialize security token'));
  csrfToken = (await response.json()).csrfToken;
}

function friendlyStatus(status: number, fallback: string) {
  if (status === 502 || status === 503 || status === 504 || status === 500) {
    return `${fallback} (HTTP ${status}). The API server is not ready yet or crashed - check the [API] lines in the terminal running "npm run dev".`;
  }
  if (status === 429) return 'Too many attempts. Please wait a few minutes and try again.';
  return `${fallback} (HTTP ${status})`;
}

const NO_CSRF = ['/api/auth/register', '/api/auth/login'];

export async function api<T>(path: string, options: RequestInit = {}, retried = false): Promise<T> {
  const method = (options.method || 'GET').toUpperCase();
  const mutating = ['POST', 'PUT', 'PATCH', 'DELETE'].includes(method);
  if (mutating && !NO_CSRF.includes(path)) await ensureCsrf();

  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    ...((options.headers as Record<string, string>) || {})
  };
  if (csrfToken && mutating) headers['x-csrf-token'] = csrfToken;

  let response: Response;
  try {
    response = await fetch(`${API}${path}`, { ...options, credentials: 'include', headers });
  } catch {
    throw new Error('Cannot reach the KitchenPro server. Check your connection and try again.');
  }

  if (response.status === 204) return undefined as T;
  const body = await response.json().catch(() => ({}));

  // Stale/expired session token: fetch a fresh one and retry once.
  if (response.status === 403 && body.error === 'Invalid CSRF token' && mutating && !retried && !NO_CSRF.includes(path)) {
    csrfToken = '';
    return api<T>(path, options, true);
  }
  if (!response.ok) throw new Error(body.error || friendlyStatus(response.status, 'Request failed'));
  if (body.csrfToken) csrfToken = body.csrfToken;
  return body as T;
}
