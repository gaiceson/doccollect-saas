import type { DisplayStatus, ItemStatus } from './types';

export const EXPIRING_SOON_DAYS = 30;
export const EXPIRING_URGENT_DAYS = 7;

const DATE_RE = /^(\d{4})-(\d{2})-(\d{2})$/;

/** Strict `YYYY-MM-DD` calendar-date check (rejects 2026-02-30). */
export function isValidDate(value: string): boolean {
  const m = DATE_RE.exec(value);
  if (!m) return false;
  const [y, mo, d] = [Number(m[1]), Number(m[2]), Number(m[3])];
  const dt = new Date(Date.UTC(y, mo - 1, d));
  return dt.getUTCFullYear() === y && dt.getUTCMonth() === mo - 1 && dt.getUTCDate() === d;
}

/** Today's date (UTC) as `YYYY-MM-DD`. */
export function todayIso(now: number | Date = Date.now()): string {
  return new Date(now).toISOString().slice(0, 10);
}

export function addDays(date: string, days: number): string {
  return new Date(Date.parse(`${date}T00:00:00Z`) + days * 86_400_000).toISOString().slice(0, 10);
}

/** Whole days from `today` until `date`; negative when `date` is in the past. */
export function daysUntil(date: string, today: string): number {
  return Math.round((Date.parse(`${date}T00:00:00Z`) - Date.parse(`${today}T00:00:00Z`)) / 86_400_000);
}

/**
 * Status shown to humans. Expiry only applies to approved documents:
 * expired once the date has passed, "expiring soon" within 30 days.
 */
export function displayStatus(item: { status: ItemStatus; expires_on: string | null }, today: string): DisplayStatus {
  if (item.status === 'approved' && item.expires_on) {
    const days = daysUntil(item.expires_on, today);
    if (days < 0) return 'expired';
    if (days <= EXPIRING_SOON_DAYS) return 'expiring_soon';
  }
  return item.status;
}

/** Whether the recipient may (re)upload this item right now. Valid approved documents are locked. */
export function canUpload(item: { status: ItemStatus; expires_on: string | null }, today: string): boolean {
  return displayStatus(item, today) !== 'approved';
}
