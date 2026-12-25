import { describe, expect, it, vi } from 'vitest';
import { billingConfigured, billingPortalUrl, buildCheckoutPayload, createCheckout, creemApiBase, planForProduct, productForPlan, signCreemPayload, verifyCreemSignature } from '@/lib/billing/creem';
import { expectCode } from '../helpers';

const ENV = {
  APP_URL: 'https://doccollect.aiautodeck.com/',
  BILLING_PROVIDER: 'creem',
  CREEM_API_KEY: 'creem_live_key',
  CREEM_PRODUCT_PRO: 'prod_pro',
  CREEM_PRODUCT_AGENCY: 'prod_biz',
};
const INPUT = { plan: 'pro' as const, workspaceId: 'ws_123', email: 'owner@example.com' };

describe('creem-signature', () => {
  const body = '{"id":"evt_1","eventType":"checkout.completed"}';

  it('is hex HMAC-SHA256 of the raw body (known vector)', () => {
    // RFC 4231 test case 2
    expect(signCreemPayload('what do ya want for nothing?', 'Jefe')).toBe('5bdcc146bf60754e6a042426089575c75a003f089d2739839dec58b964ec3843');
  });

  it('accepts a valid signature, case-insensitively', () => {
    const sig = signCreemPayload(body, 'whsec');
    expect(verifyCreemSignature(body, sig, 'whsec')).toBe(true);
    expect(verifyCreemSignature(body, sig.toUpperCase(), 'whsec')).toBe(true);
  });

  it('rejects a tampered body, a wrong secret and missing values', () => {
    const sig = signCreemPayload(body, 'whsec');
    expect(verifyCreemSignature(body + ' ', sig, 'whsec')).toBe(false);
    expect(verifyCreemSignature(body, sig, 'other')).toBe(false);
    expect(verifyCreemSignature(body, null, 'whsec')).toBe(false);
    expect(verifyCreemSignature(body, '', 'whsec')).toBe(false);
    expect(verifyCreemSignature(body, 'deadbeef', 'whsec')).toBe(false);
    expect(verifyCreemSignature(body, signCreemPayload(body, ''), '')).toBe(false);
  });
});

describe('product ↔ plan mapping', () => {
  it('maps CREEM_PRODUCT_PRO to pro and CREEM_PRODUCT_AGENCY to business', () => {
    expect(planForProduct('prod_pro', ENV)).toBe('pro');
    expect(planForProduct('prod_biz', ENV)).toBe('business');
    expect(productForPlan('pro', ENV)).toBe('prod_pro');
    expect(productForPlan('business', ENV)).toBe('prod_biz');
  });

  it('returns null for unknown or missing products', () => {
    expect(planForProduct('prod_other', ENV)).toBeNull();
    expect(planForProduct(null, ENV)).toBeNull();
    expect(planForProduct('', {})).toBeNull();
    expect(planForProduct(undefined, { CREEM_PRODUCT_PRO: undefined })).toBeNull();
    expect(productForPlan('business', {})).toBeNull();
  });
});

describe('api base & configuration', () => {
  it('picks the test API for test keys and honours an override', () => {
    expect(creemApiBase(ENV)).toBe('https://api.creem.io');
    expect(creemApiBase({ CREEM_API_KEY: 'creem_test_x' })).toBe('https://test-api.creem.io');
    expect(creemApiBase({ CREEM_API_BASE: 'https://mock.local/' })).toBe('https://mock.local');
  });

  it('requires both the provider flag and an API key', () => {
    expect(billingConfigured(ENV)).toBe(true);
    expect(billingConfigured({ ...ENV, BILLING_PROVIDER: undefined })).toBe(false);
    expect(billingConfigured({ ...ENV, CREEM_API_KEY: undefined })).toBe(false);
  });

  it('exposes BILLING_PORTAL_URL only when it is a valid https URL', () => {
    expect(billingPortalUrl({ BILLING_PORTAL_URL: 'https://www.creem.io/my-orders/login' })).toBe('https://www.creem.io/my-orders/login');
    expect(billingPortalUrl({ BILLING_PORTAL_URL: 'javascript:alert(1)' })).toBeNull();
    expect(billingPortalUrl({ BILLING_PORTAL_URL: 'http://insecure.example' })).toBeNull();
    expect(billingPortalUrl({})).toBeNull();
  });
});

describe('checkout', () => {
  it('sends metadata[workspace_id] and metadata[plan_tier] with a normalized success URL', () => {
    expect(buildCheckoutPayload(INPUT, ENV)).toEqual({
      product_id: 'prod_pro',
      request_id: 'ws_123:pro',
      success_url: 'https://doccollect.aiautodeck.com/dashboard/billing?ok=checkout',
      customer: { email: 'owner@example.com' },
      metadata: { workspace_id: 'ws_123', plan_tier: 'pro' },
    });
    expect(buildCheckoutPayload({ ...INPUT, plan: 'business' }, ENV)).toMatchObject({ product_id: 'prod_biz', metadata: { plan_tier: 'business' } });
  });

  it('fails with billing_not_configured when anything is missing', async () => {
    await expectCode(() => buildCheckoutPayload(INPUT, {}), 'billing_not_configured');
    await expectCode(() => buildCheckoutPayload(INPUT, { ...ENV, CREEM_PRODUCT_PRO: undefined }), 'billing_not_configured');
    await expectCode(() => buildCheckoutPayload(INPUT, { ...ENV, CREEM_API_KEY: undefined }), 'billing_not_configured');
  });

  it('POSTs to /v1/checkouts with the API key and returns checkout_url', async () => {
    const fetchMock = vi.fn(async () => Response.json({ checkout_url: 'https://checkout.creem.io/ch_1' }));
    const url = await createCheckout(INPUT, ENV, fetchMock as unknown as typeof fetch);
    expect(url).toBe('https://checkout.creem.io/ch_1');
    const [endpoint, init] = fetchMock.mock.calls[0] as unknown as [string, RequestInit];
    expect(endpoint).toBe('https://api.creem.io/v1/checkouts');
    expect(init.method).toBe('POST');
    expect((init.headers as Record<string, string>)['x-api-key']).toBe('creem_live_key');
    expect(JSON.parse(init.body as string).metadata).toEqual({ workspace_id: 'ws_123', plan_tier: 'pro' });
  });

  it.each([
    ['an HTTP error', async () => new Response('nope', { status: 500 })],
    ['a missing checkout_url', async () => Response.json({})],
    ['a non-https checkout_url', async () => Response.json({ checkout_url: 'javascript:alert(1)' })],
    ['a network failure', async () => Promise.reject(new Error('ECONNRESET'))],
  ])('maps %s to billing_failed', async (_label, impl) => {
    const spy = vi.spyOn(console, 'error').mockImplementation(() => {});
    await expectCode(() => createCheckout(INPUT, ENV, impl as unknown as typeof fetch), 'billing_failed');
    spy.mockRestore();
  });
});
