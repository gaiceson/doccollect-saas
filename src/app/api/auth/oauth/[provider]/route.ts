import { randomBytes } from 'node:crypto';
import { oauthStateCookie } from '@/lib/auth/cookies';
import { isOAuthProvider, oauthAuthorizeUrl } from '@/lib/auth/oauth';
import { getDb } from '@/lib/db';
import { seeOther } from '@/lib/http';
import { isPaidPlan } from '@/lib/plans';
import { clientIp, hit } from '@/lib/rate-limit';

/**
 * Starts a social sign-in: remembers a random `state` (plus the plan the visitor was
 * about to buy) in an HttpOnly cookie and sends the browser to the provider.
 */
export async function GET(req: Request, { params }: { params: Promise<{ provider: string }> }) {
  const { provider } = await params;
  const plan = new URL(req.url).searchParams.get('plan');
  const state = randomBytes(24).toString('base64url');
  const target = isOAuthProvider(provider) ? oauthAuthorizeUrl(provider, state) : null;
  // Unknown or unconfigured provider: its button is never rendered, so this is a stale or hand-typed URL.
  if (!target) return seeOther('/login?error=oauth_failed');
  if (!hit(getDb(), 'oauthIp', clientIp(req.headers)).ok) return seeOther('/login?error=rate_limited');

  return new Response(null, {
    status: 302,
    headers: { Location: target, 'Cache-Control': 'no-store', 'Set-Cookie': oauthStateCookie(`${provider}.${state}.${isPaidPlan(plan) ? plan : ''}`) },
  });
}
