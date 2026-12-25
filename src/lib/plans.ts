export type Plan = 'free' | 'pro' | 'business';

export interface PlanLimits {
  /** Max requests with status "active". */
  activeRequests: number;
  recipients: number;
  maxFileBytes: number;
  expiryTracking: boolean;
  csvExport: boolean;
  auditExport: boolean;
  whiteLabel: boolean;
}

const MB = 1024 * 1024;

/** Hard ceiling for any upload, regardless of plan. */
export const ABSOLUTE_MAX_FILE_BYTES = 25 * MB;

export const PLAN_LIMITS: Record<Plan, PlanLimits> = {
  free: { activeRequests: 3, recipients: 3, maxFileBytes: 10 * MB, expiryTracking: false, csvExport: false, auditExport: false, whiteLabel: false },
  pro: { activeRequests: 50, recipients: 50, maxFileBytes: 25 * MB, expiryTracking: true, csvExport: true, auditExport: false, whiteLabel: false },
  business: { activeRequests: Infinity, recipients: Infinity, maxFileBytes: 25 * MB, expiryTracking: true, csvExport: true, auditExport: true, whiteLabel: true },
};

export const PLAN_PRICES_USD: Record<Plan, number> = { free: 0, pro: 49, business: 99 };

export function isPlan(v: unknown): v is Plan {
  return v === 'free' || v === 'pro' || v === 'business';
}

export function isPaidPlan(v: unknown): v is 'pro' | 'business' {
  return v === 'pro' || v === 'business';
}

/**
 * The plan a workspace is entitled to right now. A paid plan with a
 * `plan_expires_at` in the past (cancelled subscription whose paid period
 * ended) silently falls back to Free without needing another webhook.
 */
export function effectivePlan(ws: { plan: Plan; plan_expires_at: number | null }, now: number = Date.now()): Plan {
  if (ws.plan !== 'free' && ws.plan_expires_at !== null && now >= ws.plan_expires_at) return 'free';
  return ws.plan;
}

export function limitsFor(ws: { plan: Plan; plan_expires_at: number | null }, now: number = Date.now()): PlanLimits {
  return PLAN_LIMITS[effectivePlan(ws, now)];
}
