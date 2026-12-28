import { getAppUrl } from '../env';
import { SESSION_TTL_MS } from '../services/auth';

export const SESSION_COOKIE = 'dc_session';
/** Short-lived CSRF state of an OAuth sign-in in progress. Scoped to the OAuth routes only. */
export const OAUTH_STATE_COOKIE = 'dc_oauth';
const OAUTH_PATH = '/api/auth/oauth';

const secure = () => (getAppUrl().startsWith('https://') ? '; Secure' : '');

/** `Set-Cookie` value for a new session, for route handlers (server actions use `setSessionCookie`). */
export function sessionCookie(token: string): string {
  return `${SESSION_COOKIE}=${token}; Path=/; Max-Age=${Math.floor(SESSION_TTL_MS / 1000)}; HttpOnly; SameSite=Lax${secure()}`;
}

/** SameSite=Lax so the cookie comes back on the provider's top-level redirect to the callback. */
export function oauthStateCookie(value: string): string {
  return `${OAUTH_STATE_COOKIE}=${value}; Path=${OAUTH_PATH}; Max-Age=600; HttpOnly; SameSite=Lax${secure()}`;
}

export function clearOauthStateCookie(): string {
  return `${OAUTH_STATE_COOKIE}=; Path=${OAUTH_PATH}; Max-Age=0; HttpOnly; SameSite=Lax${secure()}`;
}

/** Reads one cookie from a raw request (route handlers stay testable without Next's request scope). */
export function readCookie(req: Request, name: string): string | null {
  for (const part of (req.headers.get('cookie') ?? '').split(';')) {
    const i = part.indexOf('=');
    if (i > 0 && part.slice(0, i).trim() === name) return part.slice(i + 1).trim();
  }
  return null;
}
