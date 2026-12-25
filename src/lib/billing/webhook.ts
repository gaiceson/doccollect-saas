import type { Db } from '../db';
import { logAudit } from '../audit';
import { createCheckout, planForProduct, upgradeSubscription, type PaidPlan } from './creem';
import { AppError } from '../errors';
import { effectivePlan } from '../plans';
import type { Actor, WorkspaceRow } from '../types';

type Env = Record<string, string | undefined>;

export interface CreemEvent {
  id: string;
  eventType: string;
  created_at?: number;
  object?: Record<string, unknown>;
}

export type BillingOutcome =
  | 'plan_granted'
  | 'plan_revoked'
  | 'cancel_scheduled'
  | 'access_until_period_end'
  | 'recorded'
  | 'duplicate'
  | 'ignored_unknown_workspace'
  | 'ignored_unknown_product'
  | 'ignored_inactive_status'
  | 'ignored_other_subscription'
  | 'ignored_out_of_order';

/** Events that prove an active, paid (or trialing) subscription. */
const GRANT = new Set(['checkout.completed', 'subscription.active', 'subscription.paid', 'subscription.trialing', 'subscription.update']);
/** Events that end entitlement immediately. */
const REVOKE = new Set(['subscription.expired', 'subscription.paused']);

function rec(v: unknown): Record<string, unknown> | null {
  return v && typeof v === 'object' && !Array.isArray(v) ? (v as Record<string, unknown>) : null;
}

/** Creem expands relations inconsistently: a field may be an id string or an object with `id`. */
function idOf(v: unknown): string | null {
  if (typeof v === 'string' && v) return v;
  const id = rec(v)?.id;
  return typeof id === 'string' && id ? id : null;
}

function metadataValue(obj: Record<string, unknown>, key: string): string | null {
  for (const holder of [obj, rec(obj.subscription), rec(obj.order)]) {
    const v = rec(holder?.metadata)?.[key];
    if (typeof v === 'string' && v) return v;
  }
  return null;
}

export function isCreemEvent(v: unknown): v is CreemEvent {
  const e = rec(v);
  return Boolean(e && typeof e.id === 'string' && e.id && typeof e.eventType === 'string' && e.eventType);
}

function findWorkspace(db: Db, obj: Record<string, unknown>, subscriptionId: string | null, customerId: string | null): WorkspaceRow | null {
  const byMeta = metadataValue(obj, 'workspace_id');
  if (byMeta) {
    const ws = db.prepare('SELECT * FROM workspaces WHERE id = ?').get(byMeta) as WorkspaceRow | undefined;
    if (ws) return ws;
  }
  if (subscriptionId) {
    const ws = db.prepare('SELECT * FROM workspaces WHERE billing_subscription_id = ?').get(subscriptionId) as WorkspaceRow | undefined;
    if (ws) return ws;
  }
  if (customerId) {
    const ws = db.prepare('SELECT * FROM workspaces WHERE billing_customer_id = ?').get(customerId) as WorkspaceRow | undefined;
    if (ws) return ws;
  }
  return null;
}

/**
 * True while the workspace is backed by a subscription that is still running
 * (active, or cancelling at period end). Only then does "a different
 * subscription id" mean "a superseded one".
 */
export function hasLiveSubscription(ws: WorkspaceRow, now: number = Date.now()): boolean {
  return Boolean(ws.billing_subscription_id) && effectivePlan(ws, now) !== 'free' && (ws.plan_status === 'active' || ws.plan_status === 'canceling');
}

function decide(db: Db, event: CreemEvent, env: Env, now: number): { outcome: BillingOutcome; workspaceId: string | null } {
  const obj = event.object ?? {};
  const isCheckout = obj.object === 'checkout';
  const subscriptionId = isCheckout ? idOf(obj.subscription) : obj.object === 'subscription' ? idOf(obj.id) : idOf(obj.subscription);
  const customerId = idOf(obj.customer);
  const productId = idOf(obj.product) ?? idOf(rec(obj.order)?.product) ?? idOf(rec(obj.subscription)?.product);
  const status = typeof obj.status === 'string' ? obj.status : null;
  const periodEnd = Date.parse(String(obj.current_period_end_date ?? rec(obj.subscription)?.current_period_end_date ?? ''));
  const eventAt = typeof event.created_at === 'number' && Number.isFinite(event.created_at) ? event.created_at : now;

  const type = event.eventType;
  const relevant = GRANT.has(type) || REVOKE.has(type) || type === 'subscription.canceled' || type === 'subscription.scheduled_cancel';
  if (!relevant) return { outcome: 'recorded', workspaceId: null };

  const ws = findWorkspace(db, obj, subscriptionId, customerId);
  if (!ws) return { outcome: 'ignored_unknown_workspace', workspaceId: null };
  // Webhooks are retried and may arrive late; never let an older event undo a newer one.
  if (eventAt < ws.billing_event_at) return { outcome: 'ignored_out_of_order', workspaceId: ws.id };

  const otherSubscription = Boolean(ws.billing_subscription_id && subscriptionId && ws.billing_subscription_id !== subscriptionId);

  const audit = (detail: string) => logAudit(db, { workspaceId: ws.id, actor: { type: 'system', label: 'Creem' }, action: 'billing.plan_changed', entityType: 'workspace', entityId: ws.id, detail, now });

  if (GRANT.has(type)) {
    if (type === 'subscription.update' && status !== 'active' && status !== 'trialing') return { outcome: 'ignored_inactive_status', workspaceId: ws.id };
    // Only a completed checkout may move a workspace onto a different subscription while its
    // current one is still live. Otherwise a routine renewal of a superseded subscription
    // (e.g. the old Pro plan, after switching to Business) would overwrite the newer plan.
    if (type !== 'checkout.completed' && otherSubscription && hasLiveSubscription(ws, now)) return { outcome: 'ignored_other_subscription', workspaceId: ws.id };
    const plan = planForProduct(productId, env);
    if (!plan) return { outcome: 'ignored_unknown_product', workspaceId: ws.id };
    db.prepare(
      `UPDATE workspaces SET plan = ?, plan_status = 'active', plan_expires_at = NULL, billing_event_at = ?,
              billing_customer_id = COALESCE(?, billing_customer_id), billing_subscription_id = COALESCE(?, billing_subscription_id)
       WHERE id = ?`,
    ).run(plan, eventAt, customerId, subscriptionId, ws.id);
    if (ws.plan !== plan || ws.plan_status !== 'active') audit(`${ws.plan} → ${plan} (${type})`);
    return { outcome: 'plan_granted', workspaceId: ws.id };
  }

  // Everything below ends or winds down a subscription. Ignore it when it is about a
  // subscription other than the one currently backing this workspace (e.g. the old
  // Pro subscription being cancelled right after an upgrade to Business).
  if (otherSubscription) return { outcome: 'ignored_other_subscription', workspaceId: ws.id };

  if (type === 'subscription.scheduled_cancel') {
    db.prepare(`UPDATE workspaces SET plan_status = 'canceling', billing_event_at = ? WHERE id = ?`).run(eventAt, ws.id);
    return { outcome: 'cancel_scheduled', workspaceId: ws.id };
  }

  if (type === 'subscription.canceled' && Number.isFinite(periodEnd) && periodEnd > now) {
    // Cancelled mid-period: the customer keeps what they paid for until the period ends.
    db.prepare(`UPDATE workspaces SET plan_status = 'canceled', plan_expires_at = ?, billing_event_at = ? WHERE id = ?`).run(periodEnd, eventAt, ws.id);
    if (ws.plan !== 'free') audit(`${ws.plan} cancelled; access until ${new Date(periodEnd).toISOString().slice(0, 10)}`);
    return { outcome: 'access_until_period_end', workspaceId: ws.id };
  }

  const newStatus = type === 'subscription.paused' ? 'paused' : type === 'subscription.expired' ? 'expired' : 'canceled';
  db.prepare(`UPDATE workspaces SET plan = 'free', plan_status = ?, plan_expires_at = NULL, billing_event_at = ? WHERE id = ?`).run(newStatus, eventAt, ws.id);
  if (ws.plan !== 'free') audit(`${ws.plan} → free (${type})`);
  return { outcome: 'plan_revoked', workspaceId: ws.id };
}

/**
 * Applies one verified Creem webhook. Idempotent: the event id is claimed in
 * `billing_events` inside the same transaction as the plan change, so a
 * redelivered event is a no-op and a crash mid-way leaves nothing half-applied.
 */
export function processBillingEvent(db: Db, event: CreemEvent, env: Env = process.env, now: number = Date.now()): BillingOutcome {
  return db
    .transaction((): BillingOutcome => {
      if (db.prepare('SELECT 1 FROM billing_events WHERE id = ?').get(event.id)) return 'duplicate';
      const { outcome, workspaceId } = decide(db, event, env, now);
      db.prepare('INSERT INTO billing_events (id, event_type, workspace_id, outcome, payload, created_at) VALUES (?, ?, ?, ?, ?, ?)').run(
        event.id,
        event.eventType,
        workspaceId,
        outcome,
        JSON.stringify(event).slice(0, 100_000),
        now,
      );
      return outcome;
    })
    .immediate();
}

/** `pending`: Creem accepted the upgrade, but newer webhook state took precedence locally. */
export type PlanChange = { kind: 'checkout'; url: string } | { kind: 'upgraded'; plan: PaidPlan } | { kind: 'pending' };

const RANK = { free: 0, pro: 1, business: 2 } as const;

/**
 * Starts a purchase of `plan` for a workspace.
 *  - No running subscription → a new Creem checkout (the plan is granted later by webhook).
 *  - Running subscription → that same subscription is upgraded in place, so the
 *    customer is never billed for two subscriptions at once. Creem's API
 *    response is authoritative, so the plan is applied immediately.
 * Downgrades and cancellations go through the customer portal.
 */
export async function startPlanChange(
  db: Db,
  workspace: WorkspaceRow,
  actor: Actor & { email: string },
  plan: PaidPlan,
  env: Env = process.env,
  fetchImpl: typeof fetch = fetch,
  now: number = Date.now(),
): Promise<PlanChange> {
  if (!hasLiveSubscription(workspace, now)) {
    return { kind: 'checkout', url: await createCheckout({ plan, workspaceId: workspace.id, email: actor.email }, env, fetchImpl) };
  }
  if (RANK[plan] <= RANK[effectivePlan(workspace, now)]) throw new AppError('invalid_state');
  await upgradeSubscription({ subscriptionId: workspace.billing_subscription_id!, plan }, env, fetchImpl);
  // A webhook may have been applied while we were waiting on Creem. Apply the upgrade only to
  // the exact billing state we started from; otherwise the webhook's (newer) state stands and
  // Creem's own `subscription.update` for this upgrade reconciles the plan.
  const current = db.transaction((): WorkspaceRow => {
    const res = db
      .prepare(
        `UPDATE workspaces SET plan = ?, plan_status = 'active', plan_expires_at = NULL, billing_event_at = MAX(billing_event_at, ?)
         WHERE id = ? AND billing_subscription_id = ? AND billing_event_at = ?`,
      )
      .run(plan, now, workspace.id, workspace.billing_subscription_id, workspace.billing_event_at);
    if (res.changes === 1) {
      logAudit(db, { workspaceId: workspace.id, actor, action: 'billing.plan_changed', entityType: 'workspace', entityId: workspace.id, detail: `${workspace.plan} → ${plan} (subscription upgrade)`, now });
    }
    return db.prepare('SELECT * FROM workspaces WHERE id = ?').get(workspace.id) as WorkspaceRow;
  })();
  return effectivePlan(current, now) === plan ? { kind: 'upgraded', plan } : { kind: 'pending' };
}
