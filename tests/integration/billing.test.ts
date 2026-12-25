import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { POST } from '@/app/api/webhooks/billing/route';
import { setDbForTests, type Db } from '@/lib/db';
import { listAudit } from '@/lib/audit';
import { signCreemPayload } from '@/lib/billing/creem';
import { isCreemEvent, processBillingEvent, type CreemEvent } from '@/lib/billing/webhook';
import { effectivePlan, limitsFor } from '@/lib/plans';
import { count, makeTenant, reload, testDb, type Tenant } from '../helpers';

const ENV = { CREEM_PRODUCT_PRO: 'prod_pro', CREEM_PRODUCT_AGENCY: 'prod_biz' };
const NOW = Date.UTC(2026, 11, 25, 12);
const DAY = 86_400_000;

let db: Db;
let t: Tenant;
let n = 0;
beforeEach(async () => {
  db = testDb();
  t = await makeTenant(db);
});

const ws = () => reload(db, t).workspace;

function checkout(product = 'prod_pro', patch: Partial<CreemEvent> = {}, workspaceId = t.workspace.id): CreemEvent {
  n += 1;
  return {
    id: `evt_checkout_${n}`,
    eventType: 'checkout.completed',
    created_at: NOW,
    object: {
      id: 'ch_1',
      object: 'checkout',
      status: 'completed',
      product: { id: product, object: 'product' },
      customer: { id: 'cust_1', object: 'customer', email: 'owner@example.com' },
      subscription: { id: 'sub_1', object: 'subscription', product, metadata: { workspace_id: workspaceId, plan_tier: 'pro' } },
      metadata: { workspace_id: workspaceId, plan_tier: 'pro' },
    },
    ...patch,
  };
}

function subscription(eventType: string, o: { product?: string; sub?: string; status?: string; at?: number; periodEnd?: number; metadata?: Record<string, string> | null } = {}): CreemEvent {
  n += 1;
  return {
    id: `evt_sub_${n}`,
    eventType,
    created_at: o.at ?? NOW + 1000,
    object: {
      id: o.sub ?? 'sub_1',
      object: 'subscription',
      status: o.status ?? 'active',
      product: { id: o.product ?? 'prod_pro', object: 'product' },
      customer: { id: 'cust_1', object: 'customer' },
      current_period_end_date: new Date(o.periodEnd ?? NOW + 30 * DAY).toISOString(),
      ...(o.metadata === null ? {} : { metadata: o.metadata ?? { workspace_id: t.workspace.id } }),
    },
  };
}

const run = (event: CreemEvent, now = NOW) => processBillingEvent(db, event, ENV, now);

describe('plan promotion', () => {
  it('checkout.completed for CREEM_PRODUCT_PRO upgrades the workspace to Pro', () => {
    expect(run(checkout('prod_pro'))).toBe('plan_granted');
    expect(ws()).toMatchObject({ plan: 'pro', plan_status: 'active', plan_expires_at: null, billing_customer_id: 'cust_1', billing_subscription_id: 'sub_1' });
    expect(limitsFor(ws()).activeRequests).toBe(50);
    expect(listAudit(db, t.workspace.id)[0]).toMatchObject({ action: 'billing.plan_changed', actor_type: 'system', detail: 'free → pro (checkout.completed)' });
  });

  it('CREEM_PRODUCT_AGENCY upgrades to Business', () => {
    expect(run(checkout('prod_biz'))).toBe('plan_granted');
    expect(ws().plan).toBe('business');
    expect(limitsFor(ws())).toMatchObject({ whiteLabel: true, auditExport: true });
  });

  it.each(['subscription.active', 'subscription.paid', 'subscription.trialing'])('%s also grants the plan', (type) => {
    expect(run(subscription(type))).toBe('plan_granted');
    expect(ws().plan).toBe('pro');
  });

  it('decides by product id, never by the plan_tier metadata', () => {
    const event = checkout('prod_pro');
    (event.object!.metadata as Record<string, string>).plan_tier = 'business';
    run(event);
    expect(ws().plan).toBe('pro');
  });

  it('ignores unknown products without changing the plan', () => {
    expect(run(checkout('prod_someone_else'))).toBe('ignored_unknown_product');
    expect(ws().plan).toBe('free');
  });

  it('ignores events that cannot be attributed to a workspace', () => {
    expect(run(checkout('prod_pro', {}, 'ws_does_not_exist'))).toBe('ignored_unknown_workspace');
    expect(count(db, 'workspaces', `plan != 'free'`)).toBe(0);
    expect(count(db, 'billing_events')).toBe(1);
  });

  it('finds the workspace by subscription id when a later event carries no metadata', () => {
    run(checkout('prod_pro'));
    expect(run(subscription('subscription.paid', { product: 'prod_biz', metadata: null }))).toBe('plan_granted');
    expect(ws().plan).toBe('business');
  });

  it('upgrades only the workspace named in the metadata', async () => {
    const other = await makeTenant(db);
    run(checkout('prod_biz'));
    expect(reload(db, other).workspace.plan).toBe('free');
  });

  it('subscription.update syncs an active subscription but ignores inactive ones', () => {
    run(checkout('prod_pro'));
    expect(run(subscription('subscription.update', { product: 'prod_biz', status: 'active' }))).toBe('plan_granted');
    expect(ws().plan).toBe('business');
    expect(run(subscription('subscription.update', { product: 'prod_pro', status: 'canceled', at: NOW + 5000 }))).toBe('ignored_inactive_status');
    expect(ws().plan).toBe('business');
  });
});

describe('idempotency (billing_events)', () => {
  it('processes a redelivered event exactly once', () => {
    const event = checkout('prod_pro');
    expect(run(event)).toBe('plan_granted');
    db.prepare(`UPDATE workspaces SET plan = 'free' WHERE id = ?`).run(t.workspace.id); // would be re-upgraded if replayed
    expect(run(event)).toBe('duplicate');
    expect(ws().plan).toBe('free');
    expect(count(db, 'billing_events')).toBe(1);
    expect(listAudit(db, t.workspace.id).filter((a) => a.action === 'billing.plan_changed')).toHaveLength(1);
  });

  it('records every event with its outcome, including irrelevant ones', () => {
    n += 1;
    expect(run({ id: `evt_refund_${n}`, eventType: 'refund.created', created_at: NOW, object: { id: 'ref_1', object: 'refund' } })).toBe('recorded');
    expect(db.prepare('SELECT event_type, outcome FROM billing_events').all()).toEqual([{ event_type: 'refund.created', outcome: 'recorded' }]);
    expect(ws().plan).toBe('free');
  });
});

describe('cancellation and expiry', () => {
  beforeEach(() => {
    run(checkout('prod_pro'));
  });

  it('keeps paid access until the period end when cancelled mid-period', () => {
    const periodEnd = NOW + 10 * DAY;
    expect(run(subscription('subscription.canceled', { status: 'canceled', periodEnd }))).toBe('access_until_period_end');
    expect(ws()).toMatchObject({ plan: 'pro', plan_status: 'canceled', plan_expires_at: periodEnd });
    expect(effectivePlan(ws(), periodEnd - 1)).toBe('pro');
    expect(effectivePlan(ws(), periodEnd)).toBe('free');
  });

  it('downgrades immediately when the cancellation takes effect at period end', () => {
    expect(run(subscription('subscription.canceled', { status: 'canceled', periodEnd: NOW - 1000 }))).toBe('plan_revoked');
    expect(ws()).toMatchObject({ plan: 'free', plan_status: 'canceled' });
    expect(listAudit(db, t.workspace.id)[0]!.detail).toBe('pro → free (subscription.canceled)');
  });

  it.each([
    ['subscription.expired', 'expired'],
    ['subscription.paused', 'paused'],
  ])('%s downgrades to Free', (type, status) => {
    expect(run(subscription(type))).toBe('plan_revoked');
    expect(ws()).toMatchObject({ plan: 'free', plan_status: status });
  });

  it('marks a scheduled cancellation without removing access', () => {
    expect(run(subscription('subscription.scheduled_cancel'))).toBe('cancel_scheduled');
    expect(ws()).toMatchObject({ plan: 'pro', plan_status: 'canceling' });
  });

  it('restores the plan when a payment arrives after an expiry', () => {
    run(subscription('subscription.expired', { at: NOW + 1000 }));
    expect(run(subscription('subscription.paid', { at: NOW + 2000 }))).toBe('plan_granted');
    expect(ws()).toMatchObject({ plan: 'pro', plan_status: 'active' });
  });

  it('ignores the old subscription being cancelled after an upgrade to a new one', () => {
    run(subscription('subscription.active', { product: 'prod_biz', sub: 'sub_2', at: NOW + 1000 }));
    db.prepare('UPDATE workspaces SET billing_subscription_id = ? WHERE id = ?').run('sub_2', t.workspace.id);
    expect(run(subscription('subscription.canceled', { sub: 'sub_1', status: 'canceled', periodEnd: NOW - 1, at: NOW + 2000 }))).toBe('ignored_other_subscription');
    expect(ws().plan).toBe('business');
  });

  it('ignores a stale event that arrives after a newer one', () => {
    run(subscription('subscription.paid', { at: NOW + 60_000 }));
    expect(run(subscription('subscription.expired', { at: NOW + 30_000 }))).toBe('ignored_out_of_order');
    expect(ws().plan).toBe('pro');
  });
});

describe('POST /api/webhooks/billing', () => {
  const SECRET = 'whsec_test_secret';

  beforeEach(() => {
    setDbForTests(db);
    vi.stubEnv('BILLING_PROVIDER', 'creem');
    vi.stubEnv('CREEM_WEBHOOK_SECRET', SECRET);
    vi.stubEnv('CREEM_PRODUCT_PRO', 'prod_pro');
    vi.stubEnv('CREEM_PRODUCT_AGENCY', 'prod_biz');
  });
  afterEach(() => {
    vi.unstubAllEnvs();
    setDbForTests(undefined);
  });

  function send(body: string, signature: string | null = signCreemPayload(body, SECRET)) {
    const headers: Record<string, string> = { 'content-type': 'application/json' };
    if (signature !== null) headers['creem-signature'] = signature;
    return POST(new Request('https://doccollect.test/api/webhooks/billing', { method: 'POST', body, headers }));
  }

  it('accepts a correctly signed event and upgrades the plan', async () => {
    const res = await send(JSON.stringify(checkout('prod_biz')));
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ received: true, outcome: 'plan_granted' });
    expect(ws().plan).toBe('business');
  });

  it('answers a redelivery with 200 and outcome "duplicate"', async () => {
    const body = JSON.stringify(checkout('prod_pro'));
    await send(body);
    const res = await send(body);
    expect(res.status).toBe(200);
    expect((await res.json()).outcome).toBe('duplicate');
    expect(count(db, 'billing_events')).toBe(1);
  });

  it('rejects a missing, wrong or body-mismatched signature with 401', async () => {
    const body = JSON.stringify(checkout('prod_biz'));
    expect((await send(body, null)).status).toBe(401);
    expect((await send(body, 'a'.repeat(64))).status).toBe(401);
    expect((await send(body.replace('prod_biz', 'prod_pro'), signCreemPayload(body, SECRET))).status).toBe(401);
    expect((await send(body, signCreemPayload(body, 'attacker-secret'))).status).toBe(401);
    expect(ws().plan).toBe('free');
    expect(count(db, 'billing_events')).toBe(0);
  });

  it('returns 503 when the webhook secret or provider is not configured', async () => {
    vi.stubEnv('CREEM_WEBHOOK_SECRET', '');
    expect((await send(JSON.stringify(checkout()), signCreemPayload('x', ''))).status).toBe(503);
    vi.stubEnv('CREEM_WEBHOOK_SECRET', SECRET);
    vi.stubEnv('BILLING_PROVIDER', '');
    expect((await send(JSON.stringify(checkout()))).status).toBe(503);
  });

  it('returns 400 for signed but malformed payloads', async () => {
    expect((await send('not json')).status).toBe(400);
    expect((await send(JSON.stringify({ eventType: 'checkout.completed' }))).status).toBe(400);
    expect((await send('[]')).status).toBe(400);
  });

  it('acknowledges ignored events with 200 so Creem stops retrying', async () => {
    const spy = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const res = await send(JSON.stringify(checkout('prod_unknown')));
    expect(res.status).toBe(200);
    expect((await res.json()).outcome).toBe('ignored_unknown_product');
    spy.mockRestore();
  });

  it('rejects oversized bodies with 413', async () => {
    const body = JSON.stringify({ id: 'evt_big', eventType: 'x', pad: 'p'.repeat(1024 * 1024 + 10) });
    expect((await send(body)).status).toBe(413);
  });
});

describe('isCreemEvent', () => {
  it('requires a string id and eventType', () => {
    expect(isCreemEvent({ id: 'evt_1', eventType: 'checkout.completed' })).toBe(true);
    expect(isCreemEvent({ id: '', eventType: 'x' })).toBe(false);
    expect(isCreemEvent({ id: 1, eventType: 'x' })).toBe(false);
    expect(isCreemEvent(null)).toBe(false);
    expect(isCreemEvent('evt_1')).toBe(false);
  });
});
