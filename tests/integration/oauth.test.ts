import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { GET as startRoute } from '@/app/api/auth/oauth/[provider]/route';
import { GET as callbackRoute } from '@/app/api/auth/oauth/[provider]/callback/route';
import { SocialButtons } from '@/components/SocialButtons';
import { listAudit } from '@/lib/audit';
import { configuredProviders, fetchOAuthProfile, isOAuthProvider, oauthAuthorizeUrl, oauthRedirectUri, OAUTH_PROVIDERS, type OAuthProfile, type OAuthProvider } from '@/lib/auth/oauth';
import { setDbForTests, type Db } from '@/lib/db';
import { validateEnv } from '@/lib/env';
import { getDict } from '@/lib/i18n';
import { createSession, getSessionContext, login } from '@/lib/services/auth';
import { signInWithOAuth } from '@/lib/services/oauth';
import { listTemplates } from '@/lib/services/templates';
import type { UserRow } from '@/lib/types';
import { count, expectCode, makeTenant, testDb } from '../helpers';

const ALL = {
  APP_URL: 'https://doccollect.test',
  GOOGLE_CLIENT_ID: 'g-id',
  GOOGLE_CLIENT_SECRET: 'g-secret',
  MICROSOFT_CLIENT_ID: 'm-id',
  MICROSOFT_CLIENT_SECRET: 'm-secret',
  GITHUB_CLIENT_ID: 'gh-id',
  GITHUB_CLIENT_SECRET: 'gh-secret',
  KAKAO_CLIENT_ID: 'k-id',
  KAKAO_CLIENT_SECRET: 'k-secret',
};

const idToken = (claims: Record<string, unknown>) => `h.${Buffer.from(JSON.stringify(claims)).toString('base64url')}.sig`;
const MSA_TENANT = '9188040d-6c67-4c5b-b112-36a304b66dad';

/** A fake provider: answers by URL prefix and records what was requested. */
function provider(routes: Record<string, unknown>) {
  return vi.fn(async (url: string | URL, init?: RequestInit) => {
    void init; // declared so `mock.calls` exposes the request options
    const hit = Object.keys(routes).find((prefix) => String(url).startsWith(prefix));
    if (!hit) return new Response('not found', { status: 404 });
    const body = routes[hit];
    return body instanceof Response ? body.clone() : Response.json(body);
  });
}
const asFetch = (f: unknown) => f as typeof fetch;

const GOOGLE_OK = {
  'https://oauth2.googleapis.com/token': { access_token: 'at' },
  'https://openidconnect.googleapis.com/v1/userinfo': { sub: 'g-1001', email: 'Dana@Example.com', email_verified: true, name: 'Dana Kim' },
};

let db: Db;
beforeEach(() => {
  db = testDb();
  vi.spyOn(console, 'error').mockImplementation(() => {});
});
afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
  setDbForTests(undefined);
});

describe('provider configuration', () => {
  it('offers nothing when no credentials are set, and renders no buttons', () => {
    expect(configuredProviders({})).toEqual([]);
    expect(SocialButtons({ d: getDict('en'), locale: 'en', plan: null })).toBeNull();
    for (const p of OAUTH_PROVIDERS) expect(oauthAuthorizeUrl(p, 's', {})).toBeNull();
  });

  it('offers only providers whose id AND secret are both set', () => {
    expect(configuredProviders({ GOOGLE_CLIENT_ID: 'x', GOOGLE_CLIENT_SECRET: 'y', GITHUB_CLIENT_ID: 'only-id', KAKAO_CLIENT_SECRET: 'only-secret', MICROSOFT_CLIENT_ID: '  ', MICROSOFT_CLIENT_SECRET: 'z' })).toEqual(['google']);
  });

  it('puts Kakao first for Korean visitors and last for everyone else', () => {
    expect(configuredProviders(ALL, 'ko')).toEqual(['kakao', 'google', 'microsoft', 'github']);
    for (const l of ['en', 'ja', 'es'] as const) expect(configuredProviders(ALL, l)).toEqual(['google', 'microsoft', 'github', 'kakao']);
  });

  it('recognises exactly the four providers', () => {
    for (const p of ['google', 'microsoft', 'github', 'kakao']) expect(isOAuthProvider(p)).toBe(true);
    for (const p of ['facebook', 'Google', '', null, 'constructor']) expect(isOAuthProvider(p)).toBe(false);
  });

  it.each([
    ['google', 'https://accounts.google.com/o/oauth2/v2/auth', 'g-id', 'openid email profile'],
    ['microsoft', 'https://login.microsoftonline.com/common/oauth2/v2.0/authorize', 'm-id', 'openid email profile'],
    ['github', 'https://github.com/login/oauth/authorize', 'gh-id', 'read:user user:email'],
    ['kakao', 'https://kauth.kakao.com/oauth/authorize', 'k-id', null],
  ] as const)('builds the %s authorization URL', (p, base, clientId, scope) => {
    const url = new URL(oauthAuthorizeUrl(p, 'state-123', ALL)!);
    expect(url.origin + url.pathname).toBe(base);
    expect(url.searchParams.get('client_id')).toBe(clientId);
    expect(url.searchParams.get('redirect_uri')).toBe(`https://doccollect.test/api/auth/oauth/${p}/callback`);
    expect(url.searchParams.get('response_type')).toBe('code');
    expect(url.searchParams.get('state')).toBe('state-123');
    expect(url.searchParams.get('scope')).toBe(scope);
    expect(url.toString()).not.toContain('secret');
  });

  it('uses MICROSOFT_TENANT_ID when valid and falls back to common otherwise', () => {
    expect(oauthAuthorizeUrl('microsoft', 's', { ...ALL, MICROSOFT_TENANT_ID: 'contoso.onmicrosoft.com' })).toContain('/contoso.onmicrosoft.com/oauth2/');
    expect(oauthAuthorizeUrl('microsoft', 's', { ...ALL, MICROSOFT_TENANT_ID: '../evil' })).toContain('/common/oauth2/');
  });

  it('derives the redirect URI from the normalized APP_URL', () => {
    expect(oauthRedirectUri('kakao', { APP_URL: 'doccollect.aiautodeck.com/some/path' })).toBe('https://doccollect.aiautodeck.com/api/auth/oauth/kakao/callback');
  });

  it('warns about half-configured providers only', () => {
    expect(validateEnv(ALL).filter((w) => /CLIENT_ID/.test(w))).toEqual([]);
    expect(validateEnv({}).filter((w) => /CLIENT_ID/.test(w))).toEqual([]);
    const w = validateEnv({ KAKAO_CLIENT_ID: 'k', GOOGLE_CLIENT_SECRET: 's' }).filter((x) => /CLIENT_ID/.test(x));
    expect(w).toHaveLength(2);
    expect(w.join(' ')).toMatch(/GOOGLE_CLIENT_ID.*KAKAO_CLIENT_ID/s);
  });
});

describe('fetchOAuthProfile', () => {
  const run = (p: OAuthProvider, routes: Record<string, unknown>) => fetchOAuthProfile(p, 'the-code', ALL, asFetch(provider(routes)));

  it('exchanges the code with the client secret and redirect URI', async () => {
    const f = provider(GOOGLE_OK);
    const profile = await fetchOAuthProfile('google', 'the-code', ALL, asFetch(f));
    expect(profile).toEqual({ provider: 'google', providerUserId: 'g-1001', email: 'Dana@Example.com', emailVerified: true, name: 'Dana Kim' });
    const [url, init] = f.mock.calls[0]!;
    expect(String(url)).toBe('https://oauth2.googleapis.com/token');
    const body = new URLSearchParams(String(init!.body));
    expect(Object.fromEntries(body)).toEqual({ grant_type: 'authorization_code', code: 'the-code', client_id: 'g-id', client_secret: 'g-secret', redirect_uri: 'https://doccollect.test/api/auth/oauth/google/callback' });
    expect((f.mock.calls[1]![1]!.headers as Record<string, string>).Authorization).toBe('Bearer at');
  });

  it('reports an unverified Google email as unverified', async () => {
    const p = await run('google', { ...GOOGLE_OK, 'https://openidconnect.googleapis.com/v1/userinfo': { sub: 'g-2', email: 'x@example.com', email_verified: false } });
    expect(p.emailVerified).toBe(false);
  });

  it('trusts a Microsoft email only with xms_edov or a personal account', async () => {
    const ms = (claims: Record<string, unknown>) => run('microsoft', { 'https://login.microsoftonline.com/common/oauth2/v2.0/token': { access_token: 'at', id_token: idToken(claims) } });
    // A tenant admin can put any address into `email`: without the domain-verified claim it is not trusted.
    expect(await ms({ sub: 'm-1', tid: 'attacker-tenant', email: 'victim@example.com', name: 'Mallory' })).toMatchObject({ providerUserId: 'm-1', email: 'victim@example.com', emailVerified: false });
    expect((await ms({ sub: 'm-2', tid: 'contoso', email: 'dana@contoso.com', xms_edov: true })).emailVerified).toBe(true);
    expect((await ms({ sub: 'm-3', tid: 'contoso', email: 'dana@contoso.com', xms_edov: 'false' })).emailVerified).toBe(false);
    expect((await ms({ sub: 'm-4', tid: MSA_TENANT, email: 'dana@outlook.com' })).emailVerified).toBe(true);
  });

  it('takes only the primary, verified GitHub email', async () => {
    const gh = (emails: unknown) =>
      run('github', { 'https://github.com/login/oauth/access_token': { access_token: 'at' }, 'https://api.github.com/user/emails': emails, 'https://api.github.com/user': { id: 4242, login: 'danakim', name: null } });
    expect(await gh([{ email: 'old@example.com', primary: false, verified: true }, { email: 'dana@example.com', primary: true, verified: true }])).toEqual({
      provider: 'github',
      providerUserId: '4242',
      email: 'dana@example.com',
      emailVerified: true,
      name: 'danakim',
    });
    expect(await gh([{ email: 'dana@example.com', primary: true, verified: false }])).toMatchObject({ email: null, emailVerified: false });
  });

  it('requires Kakao to mark the email both valid and verified', async () => {
    const kakao = (account: Record<string, unknown>) => run('kakao', { 'https://kauth.kakao.com/oauth/token': { access_token: 'at' }, 'https://kapi.kakao.com/v2/user/me': { id: 987654321, kakao_account: account } });
    expect(await kakao({ email: 'dana@kakao.com', is_email_valid: true, is_email_verified: true, profile: { nickname: '다나' } })).toEqual({
      provider: 'kakao',
      providerUserId: '987654321',
      email: 'dana@kakao.com',
      emailVerified: true,
      name: '다나',
    });
    expect((await kakao({ email: 'dana@kakao.com', is_email_valid: true, is_email_verified: false })).emailVerified).toBe(false);
    expect(await kakao({})).toMatchObject({ email: null, emailVerified: false });
  });

  it('turns every provider-side failure into oauth_failed', async () => {
    await expectCode(() => run('google', { 'https://oauth2.googleapis.com/token': new Response('bad code', { status: 400 }) }), 'oauth_failed');
    await expectCode(() => run('github', { 'https://github.com/login/oauth/access_token': { error: 'bad_verification_code' } }), 'oauth_failed');
    await expectCode(() => run('google', { ...GOOGLE_OK, 'https://openidconnect.googleapis.com/v1/userinfo': { email: 'x@example.com', email_verified: true } }), 'oauth_failed');
    await expectCode(() => run('microsoft', { 'https://login.microsoftonline.com/common/oauth2/v2.0/token': { access_token: 'at' } }), 'oauth_failed');
    await expectCode(() => fetchOAuthProfile('google', 'c', {}, asFetch(provider({}))), 'oauth_failed');
  });
});

describe('signInWithOAuth', () => {
  const profile = (o: Partial<OAuthProfile> = {}): OAuthProfile => ({ provider: 'google', providerUserId: 'g-1001', email: 'dana@example.com', emailVerified: true, name: 'Dana Kim', ...o });
  const opts = { locale: 'en' as const, workspaceName: (n: string) => `${n}'s workspace`, ip: '203.0.113.9' };
  const userByEmail = (email: string) => db.prepare('SELECT * FROM users WHERE email = ?').get(email) as UserRow | undefined;

  it('creates the user, a workspace and starter templates on first sign-in', async () => {
    const res = await signInWithOAuth(db, profile(), { ...opts, locale: 'ko', workspaceName: (n) => `${n}님의 워크스페이스` });
    expect(res).toMatchObject({ outcome: 'created', passwordDisabled: false });
    const user = userByEmail('dana@example.com')!;
    expect(user).toMatchObject({ id: res.userId, name: 'Dana Kim', locale: 'ko', role: 'owner' });
    expect(db.prepare('SELECT name, plan FROM workspaces WHERE id = ?').get(user.workspace_id)).toEqual({ name: 'Dana Kim님의 워크스페이스', plan: 'free' });
    expect(listTemplates(db, user.workspace_id)).toHaveLength(3);
    expect(count(db, 'oauth_accounts')).toBe(1);
    // Nobody knows the generated password, so the password form cannot open a social-only account.
    await expectCode(() => login(db, 'dana@example.com', ''), 'invalid_credentials');
  });

  it('signs a returning user in by provider id, even after their email changed there', async () => {
    const first = await signInWithOAuth(db, profile(), opts);
    const again = await signInWithOAuth(db, profile({ email: 'renamed@example.com', emailVerified: false }), opts);
    expect(again).toEqual({ userId: first.userId, outcome: 'login', passwordDisabled: false });
    expect(count(db, 'users')).toBe(1);
  });

  it('falls back to the mailbox name when the provider gives no display name', async () => {
    await signInWithOAuth(db, profile({ name: null, email: 'jordan.lee@example.com' }), opts);
    expect(userByEmail('jordan.lee@example.com')!.name).toBe('jordan.lee');
  });

  it('neither creates nor links anything for a missing or unverified email', async () => {
    const t = await makeTenant(db);
    await expectCode(() => signInWithOAuth(db, profile({ email: t.user.email, emailVerified: false }), opts), 'oauth_email');
    await expectCode(() => signInWithOAuth(db, profile({ email: null }), opts), 'oauth_email');
    await expectCode(() => signInWithOAuth(db, profile({ email: 'not-an-email' }), opts), 'oauth_email');
    expect(count(db, 'oauth_accounts')).toBe(0);
    expect(count(db, 'users')).toBe(1);
    // The existing password account is untouched.
    expect((await login(db, t.user.email, 'correct horse battery')).id).toBe(t.user.id);
  });

  it('links a verified identity to the existing account, revoking the old password and sessions', async () => {
    const t = await makeTenant(db);
    const { token } = createSession(db, t.user.id);
    const res = await signInWithOAuth(db, profile({ email: t.user.email.toUpperCase() }), opts);
    expect(res).toEqual({ userId: t.user.id, outcome: 'linked', passwordDisabled: true });
    expect(count(db, 'users')).toBe(1);
    expect(count(db, 'workspaces')).toBe(1);
    // Whoever held the old password or a session (possibly not the mailbox owner) is locked out.
    await expectCode(() => login(db, t.user.email, 'correct horse battery'), 'invalid_credentials');
    expect(getSessionContext(db, token)).toBeNull();
    expect(listAudit(db, t.workspace.id)[0]).toMatchObject({ action: 'account.social_linked', detail: 'google (password sign-in turned off)', ip: '203.0.113.9' });
  });

  it('adds a second provider to an already-proven account without revoking its sessions', async () => {
    const first = await signInWithOAuth(db, profile(), opts);
    const { token } = createSession(db, first.userId);
    const res = await signInWithOAuth(db, profile({ provider: 'kakao', providerUserId: 'k-77' }), opts);
    expect(res).toEqual({ userId: first.userId, outcome: 'linked', passwordDisabled: false });
    expect(getSessionContext(db, token)?.user.id).toBe(first.userId);
    expect(count(db, 'oauth_accounts')).toBe(2);
    expect(count(db, 'users')).toBe(1);
  });

  it('keeps the same provider id on different providers apart', async () => {
    const a = await signInWithOAuth(db, profile({ provider: 'google', providerUserId: '42', email: 'a@example.com' }), opts);
    const b = await signInWithOAuth(db, profile({ provider: 'github', providerUserId: '42', email: 'b@example.com' }), opts);
    expect(a.userId).not.toBe(b.userId);
  });

  it('honours ALLOW_SIGNUP=false for new accounts but still lets linked users in', async () => {
    const first = await signInWithOAuth(db, profile(), opts);
    const closed = { ...opts, env: { ALLOW_SIGNUP: 'false' } };
    await expectCode(() => signInWithOAuth(db, profile({ providerUserId: 'g-new', email: 'new@example.com' }), closed), 'signup_disabled');
    expect(count(db, 'users')).toBe(1);
    expect((await signInWithOAuth(db, profile(), closed)).userId).toBe(first.userId);
  });
});

describe('OAuth routes', () => {
  const ctx = (p: string) => ({ params: Promise.resolve({ provider: p }) });
  const cookieOf = (res: Response, name: string) =>
    res.headers
      .getSetCookie()
      .find((c) => c.startsWith(`${name}=`));

  beforeEach(() => {
    setDbForTests(db);
    for (const [k, v] of Object.entries(ALL)) vi.stubEnv(k, v);
  });

  async function start(p = 'google', query = '') {
    const res = await startRoute(new Request(`https://doccollect.test/api/auth/oauth/${p}${query}`), ctx(p));
    const set = cookieOf(res, 'dc_oauth') ?? '';
    return { res, set, value: set.split(';')[0]!.slice('dc_oauth='.length), state: new URL(res.headers.get('location') ?? '/', 'https://doccollect.test').searchParams.get('state') ?? '' };
  }

  const callback = (p: string, query: string, cookie?: string) =>
    callbackRoute(new Request(`https://doccollect.test/api/auth/oauth/${p}/callback${query}`, { headers: cookie ? { cookie } : {} }), ctx(p));

  it('start: redirects to the provider and stores the state in a scoped HttpOnly cookie', async () => {
    const { res, set, value, state } = await start('google', '?plan=pro');
    expect(res.status).toBe(302);
    expect(res.headers.get('location')).toMatch(/^https:\/\/accounts\.google\.com\/o\/oauth2\/v2\/auth\?/);
    expect(state.length).toBeGreaterThanOrEqual(32);
    expect(value).toBe(`google.${state}.pro`);
    expect(set).toMatch(/Path=\/api\/auth\/oauth; Max-Age=600; HttpOnly; SameSite=Lax; Secure$/);
    // Every start gets a fresh state.
    expect((await start()).state).not.toBe(state);
  });

  it('start: ignores an unknown plan and refuses unknown or unconfigured providers', async () => {
    expect((await start('google', '?plan=enterprise')).value).toMatch(/^google\.[\w-]+\.$/);
    const unknown = await start('facebook');
    expect(unknown.res.status).toBe(303);
    expect(unknown.res.headers.get('location')).toBe('/login?error=oauth_failed');
    vi.stubEnv('KAKAO_CLIENT_SECRET', '');
    const hidden = await start('kakao');
    expect(hidden.res.headers.get('location')).toBe('/login?error=oauth_failed');
    expect(hidden.set).toBe('');
  });

  it('callback: signs a new user in, issues a session and clears the state', async () => {
    const f = provider(GOOGLE_OK);
    vi.stubGlobal('fetch', f);
    const { value, state } = await start();
    const res = await callback('google', `?code=abc&state=${state}`, `lang=ja; dc_oauth=${value}`);
    expect(res.status).toBe(303);
    expect(res.headers.get('location')).toBe('/dashboard');
    expect(cookieOf(res, 'dc_oauth')).toMatch(/^dc_oauth=; .*Max-Age=0/);
    const session = cookieOf(res, 'dc_session')!;
    expect(session).toMatch(/Path=\/; Max-Age=2592000; HttpOnly; SameSite=Lax; Secure$/);
    const auth = getSessionContext(db, session.split(';')[0]!.slice('dc_session='.length))!;
    expect(auth.user).toMatchObject({ email: 'dana@example.com', locale: 'ja' });
    expect(auth.workspace.name).toBe('Dana Kimのワークスペース');
    expect(listTemplates(db, auth.workspace.id)[0]!.name).toContain('取引先オンボーディング');
  });

  it('callback: carries the chosen plan to the billing page', async () => {
    vi.stubGlobal('fetch', provider(GOOGLE_OK));
    const { value, state } = await start('google', '?plan=business');
    const res = await callback('google', `?code=abc&state=${state}`, `dc_oauth=${value}`);
    expect(res.headers.get('location')).toBe('/dashboard/billing?plan=business');
  });

  it('callback: tells an existing password user that the password was turned off', async () => {
    const t = await makeTenant(db);
    vi.stubGlobal('fetch', provider({ ...GOOGLE_OK, 'https://openidconnect.googleapis.com/v1/userinfo': { sub: 'g-9', email: t.user.email, email_verified: true } }));
    const { value, state } = await start('google', '?plan=pro');
    const res = await callback('google', `?code=abc&state=${state}`, `dc_oauth=${value}`);
    expect(res.headers.get('location')).toBe('/dashboard/billing?plan=pro&ok=linked');
    expect(count(db, 'users')).toBe(1);
  });

  it('callback: rejects a missing, foreign or mismatched state without contacting the provider (CSRF)', async () => {
    const f = provider(GOOGLE_OK);
    vi.stubGlobal('fetch', f);
    const { value, state } = await start();
    const other = await start();
    for (const res of [
      await callback('google', `?code=abc&state=${state}`), // no cookie: flow was not started in this browser
      await callback('google', `?code=abc&state=${other.state}`, `dc_oauth=${value}`), // attacker-supplied state
      await callback('google', '?code=abc', `dc_oauth=${value}`),
      await callback('github', `?code=abc&state=${state}`, `dc_oauth=${value}`), // state issued for another provider
      await callback('google', '?code=abc&state=', 'dc_oauth=google..'),
    ]) {
      expect(res.status).toBe(303);
      expect(res.headers.get('location')).toBe('/login?error=oauth_state');
      expect(cookieOf(res, 'dc_session')).toBeUndefined();
      expect(cookieOf(res, 'dc_oauth')).toMatch(/Max-Age=0/);
    }
    expect(f).not.toHaveBeenCalled();
    expect(count(db, 'users')).toBe(0);
    expect(count(db, 'sessions')).toBe(0);
  });

  it('callback: reports cancellation, provider errors and unverified emails on the login page', async () => {
    const f = provider({ ...GOOGLE_OK, 'https://openidconnect.googleapis.com/v1/userinfo': { sub: 'g-5', email: 'x@example.com', email_verified: false } });
    vi.stubGlobal('fetch', f);
    let s = await start('google', '?plan=pro');
    expect((await callback('google', `?error=access_denied&state=${s.state}`, `dc_oauth=${s.value}`)).headers.get('location')).toBe('/login?error=oauth_failed&plan=pro');
    expect(f).not.toHaveBeenCalled();
    s = await start();
    expect((await callback('google', `?code=abc&state=${s.state}`, `dc_oauth=${s.value}`)).headers.get('location')).toBe('/login?error=oauth_email');
    vi.stubGlobal('fetch', provider({ 'https://oauth2.googleapis.com/token': new Response('nope', { status: 500 }) }));
    s = await start();
    expect((await callback('google', `?code=abc&state=${s.state}`, `dc_oauth=${s.value}`)).headers.get('location')).toBe('/login?error=oauth_failed');
    expect(count(db, 'users')).toBe(0);
  });

  it('callback: closed sign-ups stop new social accounts', async () => {
    vi.stubEnv('ALLOW_SIGNUP', 'false');
    vi.stubGlobal('fetch', provider(GOOGLE_OK));
    const s = await start();
    expect((await callback('google', `?code=abc&state=${s.state}`, `dc_oauth=${s.value}`)).headers.get('location')).toBe('/login?error=signup_disabled');
    expect(count(db, 'users')).toBe(0);
  });
});
