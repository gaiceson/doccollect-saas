import { AppError } from '../errors';
import { getAppUrl } from '../env';
import type { Locale } from '../types';

type Env = Record<string, string | undefined>;

export const OAUTH_PROVIDERS = ['google', 'microsoft', 'github', 'kakao'] as const;
export type OAuthProvider = (typeof OAUTH_PROVIDERS)[number];

export function isOAuthProvider(v: unknown): v is OAuthProvider {
  return typeof v === 'string' && (OAUTH_PROVIDERS as readonly string[]).includes(v);
}

const ENV_PREFIX: Record<OAuthProvider, string> = { google: 'GOOGLE', microsoft: 'MICROSOFT', github: 'GITHUB', kakao: 'KAKAO' };

/** A provider is usable only when both its client id and secret are set. */
export function oauthCredentials(provider: OAuthProvider, env: Env = process.env): { clientId: string; clientSecret: string } | null {
  const clientId = env[`${ENV_PREFIX[provider]}_CLIENT_ID`]?.trim();
  const clientSecret = env[`${ENV_PREFIX[provider]}_CLIENT_SECRET`]?.trim();
  return clientId && clientSecret ? { clientId, clientSecret } : null;
}

/**
 * Providers to offer, in display order. Unconfigured ones are simply left out,
 * so a server without any OAuth credentials shows no social buttons at all.
 * Kakao leads for Korean visitors and trails for everyone else.
 */
export function configuredProviders(env: Env = process.env, locale: Locale = 'en'): OAuthProvider[] {
  const order: OAuthProvider[] = locale === 'ko' ? ['kakao', 'google', 'microsoft', 'github'] : ['google', 'microsoft', 'github', 'kakao'];
  return order.filter((p) => oauthCredentials(p, env) !== null);
}

/** `common` (work + personal accounts) unless a specific tenant is configured. */
function microsoftTenant(env: Env): string {
  const t = env.MICROSOFT_TENANT_ID?.trim();
  return t && /^[A-Za-z0-9.-]+$/.test(t) ? t : 'common';
}

export function oauthRedirectUri(provider: OAuthProvider, env: Env = process.env): string {
  return `${getAppUrl(env)}/api/auth/oauth/${provider}/callback`;
}

interface Endpoints {
  authorize: string;
  token: string;
  /** Empty for Kakao: its consent items are configured in the Kakao developer console. */
  scope: string;
}

function endpoints(provider: OAuthProvider, env: Env): Endpoints {
  switch (provider) {
    case 'google':
      return { authorize: 'https://accounts.google.com/o/oauth2/v2/auth', token: 'https://oauth2.googleapis.com/token', scope: 'openid email profile' };
    case 'microsoft': {
      const base = `https://login.microsoftonline.com/${microsoftTenant(env)}/oauth2/v2.0`;
      return { authorize: `${base}/authorize`, token: `${base}/token`, scope: 'openid email profile' };
    }
    case 'github':
      return { authorize: 'https://github.com/login/oauth/authorize', token: 'https://github.com/login/oauth/access_token', scope: 'read:user user:email' };
    case 'kakao':
      return { authorize: 'https://kauth.kakao.com/oauth/authorize', token: 'https://kauth.kakao.com/oauth/token', scope: '' };
  }
}

/** Where to send the browser to start the authorization-code flow. Null when the provider is not configured. */
export function oauthAuthorizeUrl(provider: OAuthProvider, state: string, env: Env = process.env): string | null {
  const creds = oauthCredentials(provider, env);
  if (!creds) return null;
  const ep = endpoints(provider, env);
  const url = new URL(ep.authorize);
  url.searchParams.set('client_id', creds.clientId);
  url.searchParams.set('redirect_uri', oauthRedirectUri(provider, env));
  url.searchParams.set('response_type', 'code');
  url.searchParams.set('state', state);
  if (ep.scope) url.searchParams.set('scope', ep.scope);
  if (provider === 'google' || provider === 'microsoft') url.searchParams.set('prompt', 'select_account');
  return url.toString();
}

export interface OAuthProfile {
  provider: OAuthProvider;
  /** The provider's stable account id. This, never the email, identifies a returning user. */
  providerUserId: string;
  email: string | null;
  /** True only when the provider itself vouches that this person controls `email`. */
  emailVerified: boolean;
  name: string | null;
}

const TIMEOUT_MS = 10_000;
/** Tenant id of personal Microsoft accounts, whose addresses Microsoft has verified itself. */
const MICROSOFT_CONSUMER_TENANT = '9188040d-6c67-4c5b-b112-36a304b66dad';

type Json = Record<string, unknown>;

const str = (v: unknown): string | null => (typeof v === 'string' && v.trim() ? v.trim() : null);
const truthy = (v: unknown): boolean => v === true || v === 'true' || v === 1 || v === '1';
const obj = (v: unknown): Json => (v && typeof v === 'object' && !Array.isArray(v) ? (v as Json) : {});

async function json(res: Response): Promise<unknown> {
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  return res.json();
}

async function getJson(url: string, accessToken: string, fetchImpl: typeof fetch): Promise<unknown> {
  return json(
    await fetchImpl(url, {
      headers: { Authorization: `Bearer ${accessToken}`, Accept: 'application/json', 'User-Agent': 'DocCollect' },
      signal: AbortSignal.timeout(TIMEOUT_MS),
    }),
  );
}

/** The ID token arrives straight from the token endpoint over TLS, so its payload is read without a signature check (OIDC Core §3.1.3.7). */
function idTokenClaims(idToken: unknown): Json {
  const payload = typeof idToken === 'string' ? idToken.split('.')[1] : undefined;
  if (!payload) throw new Error('missing id_token');
  return obj(JSON.parse(Buffer.from(payload, 'base64url').toString('utf8')));
}

async function loadProfile(provider: OAuthProvider, token: Json, fetchImpl: typeof fetch): Promise<OAuthProfile> {
  const accessToken = str(token.access_token);
  if (!accessToken) throw new Error('missing access_token');

  if (provider === 'google') {
    const u = obj(await getJson('https://openidconnect.googleapis.com/v1/userinfo', accessToken, fetchImpl));
    return { provider, providerUserId: String(u.sub ?? ''), email: str(u.email), emailVerified: truthy(u.email_verified), name: str(u.name) };
  }

  if (provider === 'microsoft') {
    const c = idTokenClaims(token.id_token);
    // Entra ID lets a tenant admin put any address into `email`, so it only counts when Microsoft
    // says the domain owner is verified (`xms_edov`) or the account is a personal Microsoft account.
    const verified = truthy(c.xms_edov) || c.tid === MICROSOFT_CONSUMER_TENANT;
    return { provider, providerUserId: String(c.sub ?? ''), email: str(c.email), emailVerified: verified, name: str(c.name) };
  }

  if (provider === 'github') {
    const u = obj(await getJson('https://api.github.com/user', accessToken, fetchImpl));
    const emails = await getJson('https://api.github.com/user/emails', accessToken, fetchImpl);
    const primary = (Array.isArray(emails) ? emails.map(obj) : []).find((e) => e.primary === true && e.verified === true);
    return { provider, providerUserId: String(u.id ?? ''), email: str(primary?.email), emailVerified: Boolean(primary), name: str(u.name) ?? str(u.login) };
  }

  const u = obj(await getJson('https://kapi.kakao.com/v2/user/me', accessToken, fetchImpl));
  const account = obj(u.kakao_account);
  return {
    provider,
    providerUserId: String(u.id ?? ''),
    email: str(account.email),
    emailVerified: truthy(account.is_email_valid) && truthy(account.is_email_verified),
    name: str(obj(account.profile).nickname),
  };
}

/**
 * Exchanges an authorization code for the signed-in person's profile.
 * Any provider-side failure surfaces as the translatable `oauth_failed`.
 */
export async function fetchOAuthProfile(provider: OAuthProvider, code: string, env: Env = process.env, fetchImpl: typeof fetch = fetch): Promise<OAuthProfile> {
  const creds = oauthCredentials(provider, env);
  if (!creds) throw new AppError('oauth_failed');
  try {
    const token = obj(
      await json(
        await fetchImpl(endpoints(provider, env).token, {
          method: 'POST',
          headers: { 'Content-Type': 'application/x-www-form-urlencoded', Accept: 'application/json' },
          body: new URLSearchParams({
            grant_type: 'authorization_code',
            code,
            client_id: creds.clientId,
            client_secret: creds.clientSecret,
            redirect_uri: oauthRedirectUri(provider, env),
          }),
          signal: AbortSignal.timeout(TIMEOUT_MS),
        }),
      ),
    );
    const profile = await loadProfile(provider, token, fetchImpl);
    if (!profile.providerUserId) throw new Error('profile has no account id');
    return profile;
  } catch (e) {
    console.error(`[doccollect:oauth] ${provider} sign-in failed:`, e instanceof Error ? e.message : e);
    throw new AppError('oauth_failed');
  }
}
