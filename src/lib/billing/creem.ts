import { createHmac, timingSafeEqual } from 'node:crypto';
import { AppError } from '../errors';
import { billingProvider, getAppUrl } from '../env';

type Env = Record<string, string | undefined>;
export type PaidPlan = 'pro' | 'business';

/** `creem-signature` = hex(HMAC-SHA256(webhook secret, raw request body)). */
export function signCreemPayload(rawBody: string, secret: string): string {
  return createHmac('sha256', secret).update(rawBody).digest('hex');
}

export function verifyCreemSignature(rawBody: string, signature: string | null | undefined, secret: string): boolean {
  if (!signature || !secret) return false;
  const expected = Buffer.from(signCreemPayload(rawBody, secret));
  const actual = Buffer.from(signature.trim().toLowerCase());
  return expected.length === actual.length && timingSafeEqual(expected, actual);
}

/** Business is sold under CREEM_PRODUCT_AGENCY (name shared with ClientPort's env layout). */
export function productForPlan(plan: PaidPlan, env: Env = process.env): string | null {
  return (plan === 'pro' ? env.CREEM_PRODUCT_PRO : env.CREEM_PRODUCT_AGENCY)?.trim() || null;
}

/** The product id — never client-supplied metadata — decides which plan a payment unlocks. */
export function planForProduct(productId: string | null | undefined, env: Env = process.env): PaidPlan | null {
  if (!productId) return null;
  if (productId === env.CREEM_PRODUCT_PRO?.trim()) return 'pro';
  if (productId === env.CREEM_PRODUCT_AGENCY?.trim()) return 'business';
  return null;
}

export function creemApiBase(env: Env = process.env): string {
  const override = env.CREEM_API_BASE?.trim().replace(/\/+$/, '');
  if (override) return override;
  return env.CREEM_API_KEY?.startsWith('creem_test_') ? 'https://test-api.creem.io' : 'https://api.creem.io';
}

export function billingConfigured(env: Env = process.env): boolean {
  return billingProvider(env) === 'creem' && Boolean(env.CREEM_API_KEY);
}

export interface CheckoutPayload {
  product_id: string;
  request_id: string;
  success_url: string;
  customer: { email: string };
  metadata: { workspace_id: string; plan_tier: PaidPlan };
}

/**
 * Body for `POST /v1/checkouts`. `metadata[workspace_id]` and
 * `metadata[plan_tier]` are echoed back on every webhook for the resulting
 * subscription, which is how payments are attributed to a workspace.
 */
export function buildCheckoutPayload(input: { plan: PaidPlan; workspaceId: string; email: string }, env: Env = process.env): CheckoutPayload {
  const productId = productForPlan(input.plan, env);
  if (!billingConfigured(env) || !productId) throw new AppError('billing_not_configured');
  return {
    product_id: productId,
    request_id: `${input.workspaceId}:${input.plan}`,
    success_url: `${getAppUrl(env)}/dashboard/billing?ok=checkout`,
    customer: { email: input.email },
    metadata: { workspace_id: input.workspaceId, plan_tier: input.plan },
  };
}

/** Creates a hosted checkout session and returns the URL to redirect the customer to. */
export async function createCheckout(
  input: { plan: PaidPlan; workspaceId: string; email: string },
  env: Env = process.env,
  fetchImpl: typeof fetch = fetch,
): Promise<string> {
  const payload = buildCheckoutPayload(input, env);
  let url: unknown;
  try {
    const res = await fetchImpl(`${creemApiBase(env)}/v1/checkouts`, {
      method: 'POST',
      headers: { 'x-api-key': env.CREEM_API_KEY!, 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
      signal: AbortSignal.timeout(15_000),
    });
    if (!res.ok) throw new Error(`Creem responded ${res.status}`);
    url = ((await res.json()) as { checkout_url?: unknown }).checkout_url;
  } catch (e) {
    console.error('[doccollect:billing] checkout creation failed:', e);
    throw new AppError('billing_failed');
  }
  if (typeof url !== 'string' || !/^https:\/\//.test(url)) throw new AppError('billing_failed');
  return url;
}

/**
 * Moves an existing subscription to another product (`POST /v1/subscriptions/{id}/upgrade`).
 * Used for Pro → Business so the customer never ends up with two subscriptions
 * billing in parallel. Returns the product id Creem reports afterwards.
 */
export async function upgradeSubscription(input: { subscriptionId: string; plan: PaidPlan }, env: Env = process.env, fetchImpl: typeof fetch = fetch): Promise<string> {
  const productId = productForPlan(input.plan, env);
  if (!billingConfigured(env) || !productId) throw new AppError('billing_not_configured');
  try {
    const res = await fetchImpl(`${creemApiBase(env)}/v1/subscriptions/${encodeURIComponent(input.subscriptionId)}/upgrade`, {
      method: 'POST',
      headers: { 'x-api-key': env.CREEM_API_KEY!, 'Content-Type': 'application/json' },
      body: JSON.stringify({ product_id: productId, update_behavior: 'proration-charge-immediately' }),
      signal: AbortSignal.timeout(15_000),
    });
    if (!res.ok) throw new Error(`Creem responded ${res.status}`);
    const product = ((await res.json()) as { product?: unknown }).product;
    const reported = typeof product === 'string' ? product : (product as { id?: unknown } | null)?.id;
    if (reported !== productId) throw new Error('Creem did not confirm the new product');
    return productId;
  } catch (e) {
    console.error('[doccollect:billing] subscription upgrade failed:', e);
    throw new AppError('billing_failed');
  }
}

/** Customer portal link, only when it is a well-formed https URL. */
export function billingPortalUrl(env: Env = process.env): string | null {
  const raw = env.BILLING_PORTAL_URL?.trim();
  if (!raw) return null;
  try {
    return new URL(raw).protocol === 'https:' ? raw : null;
  } catch {
    return null;
  }
}
