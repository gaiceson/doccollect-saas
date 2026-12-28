import { timingSafeEqual } from 'node:crypto';
import { clearOauthStateCookie, OAUTH_STATE_COOKIE, readCookie, sessionCookie } from '@/lib/auth/cookies';
import { fetchOAuthProfile, isOAuthProvider } from '@/lib/auth/oauth';
import { getDb } from '@/lib/db';
import { AppError, type ErrorCode } from '@/lib/errors';
import { getDict } from '@/lib/i18n';
import { DEFAULT_LOCALE, isLocale, LEGACY_LOCALE_COOKIE, LOCALE_COOKIE } from '@/lib/i18n/config';
import { isPaidPlan } from '@/lib/plans';
import { clientIp, hit } from '@/lib/rate-limit';
import { createSession } from '@/lib/services/auth';
import { signInWithOAuth } from '@/lib/services/oauth';

function sameState(a: string, b: string): boolean {
  const x = Buffer.from(a);
  const y = Buffer.from(b);
  return x.length === y.length && timingSafeEqual(x, y);
}

function redirectTo(path: string, cookies: string[]): Response {
  const headers = new Headers({ Location: path, 'Cache-Control': 'no-store' });
  for (const c of cookies) headers.append('Set-Cookie', c);
  return new Response(null, { status: 303, headers });
}

/**
 * Finishes a social sign-in. The `state` in the query must match the one in the
 * HttpOnly cookie set when this browser started the flow (CSRF / login-fixation guard);
 * only then is the code exchanged and a session issued.
 */
export async function GET(req: Request, { params }: { params: Promise<{ provider: string }> }) {
  const { provider } = await params;
  const query = new URL(req.url).searchParams;
  const [cookieProvider = '', cookieState = '', cookiePlan = ''] = (readCookie(req, OAUTH_STATE_COOKIE) ?? '').split('.');
  const plan = isPaidPlan(cookiePlan) ? cookiePlan : null;
  // The state is single-use: it is cleared on every outcome.
  const cleared = [clearOauthStateCookie()];
  const fail = (code: ErrorCode) => redirectTo(`/login?error=${code}${plan ? `&plan=${plan}` : ''}`, cleared);

  if (!isOAuthProvider(provider)) return fail('oauth_failed');
  const state = query.get('state') ?? '';
  if (!cookieState || cookieProvider !== provider || !sameState(state, cookieState)) return fail('oauth_state');
  const code = query.get('code');
  // The visitor pressed "Cancel" at the provider, or the provider reported an error.
  if (query.get('error') || !code) return fail('oauth_failed');

  const db = getDb();
  const ip = clientIp(req.headers);
  if (!hit(db, 'oauthIp', ip).ok) return fail('rate_limited');

  try {
    const profile = await fetchOAuthProfile(provider, code);
    const lang = readCookie(req, LOCALE_COOKIE) ?? readCookie(req, LEGACY_LOCALE_COOKIE);
    const locale = isLocale(lang) ? lang : DEFAULT_LOCALE;
    const result = await signInWithOAuth(db, profile, {
      locale,
      ip,
      workspaceName: (name) => getDict(locale).auth.defaultWorkspace.replace('{name}', name),
    });
    const { token } = createSession(db, result.userId);
    const dest = new URLSearchParams();
    if (plan) dest.set('plan', plan);
    if (result.passwordDisabled) dest.set('ok', 'linked');
    const qs = dest.toString();
    return redirectTo(`${plan ? '/dashboard/billing' : '/dashboard'}${qs ? `?${qs}` : ''}`, [...cleared, sessionCookie(token)]);
  } catch (e) {
    if (e instanceof AppError) return fail(e.code);
    console.error('[doccollect:oauth] callback failed:', e);
    return fail('oauth_failed');
  }
}
