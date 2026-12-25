import type { Db } from '../db';
import { getAppUrl } from '../env';
import { limitsFor } from '../plans';
import { addDays, daysUntil, EXPIRING_SOON_DAYS, EXPIRING_URGENT_DAYS, todayIso } from '../status';
import { toCsv } from '../csv';
import { queueEmail } from '../email/send';
import { listOwners } from './auth';
import type { WorkspaceRow } from '../types';

export const EXPIRY_FILTERS = ['all', '30', '7', 'expired'] as const;
export type ExpiryFilter = (typeof EXPIRY_FILTERS)[number];

export function toExpiryFilter(v: unknown): ExpiryFilter {
  return (EXPIRY_FILTERS as readonly unknown[]).includes(v) ? (v as ExpiryFilter) : 'all';
}

export interface ExpiryRow {
  item_id: string;
  request_id: string;
  document: string;
  request_title: string;
  company_name: string;
  contact_name: string;
  email: string;
  expires_on: string;
  days_left: number;
}

/**
 * Approved documents on active requests that are expired or expire within the
 * window. `all` = expired + next 30 days; `30`/`7` = still valid but due
 * within that many days; `expired` = past their date.
 */
export function listExpiry(db: Db, workspaceId: string, filter: ExpiryFilter, today: string = todayIso()): ExpiryRow[] {
  const [from, to] =
    filter === 'expired'
      ? ['0000-01-01', addDays(today, -1)]
      : filter === '7'
        ? [today, addDays(today, EXPIRING_URGENT_DAYS)]
        : filter === '30'
          ? [today, addDays(today, EXPIRING_SOON_DAYS)]
          : ['0000-01-01', addDays(today, EXPIRING_SOON_DAYS)];
  const rows = db
    .prepare(
      `SELECT i.id AS item_id, q.id AS request_id, i.name AS document, q.title AS request_title,
              r.company_name, r.contact_name, r.email, i.expires_on
       FROM request_items i
       JOIN requests q ON q.id = i.request_id
       JOIN recipients r ON r.id = q.recipient_id
       WHERE i.workspace_id = ? AND q.status = 'active' AND i.status = 'approved'
         AND i.expires_on IS NOT NULL AND i.expires_on BETWEEN ? AND ?
       ORDER BY i.expires_on, r.company_name`,
    )
    .all(workspaceId, from, to) as Omit<ExpiryRow, 'days_left'>[];
  return rows.map((r) => ({ ...r, days_left: daysUntil(r.expires_on, today) }));
}

export function expiryCsv(rows: ExpiryRow[]): string {
  return toCsv(
    ['Company', 'Contact', 'Email', 'Request', 'Document', 'Expires on', 'Days left', 'Status'],
    rows.map((r) => [r.company_name, r.contact_name, r.email, r.request_title, r.document, r.expires_on, r.days_left, r.days_left < 0 ? 'Expired' : 'Expiring soon']),
  );
}

type ReminderKind = 'd30' | 'd7' | 'expired';

function reminderKind(daysLeft: number): ReminderKind {
  return daysLeft < 0 ? 'expired' : daysLeft <= EXPIRING_URGENT_DAYS ? 'd7' : 'd30';
}

/**
 * Daily job: emails each workspace on a plan with expiry tracking a digest of
 * documents that newly crossed the 30-day, 7-day or expired threshold. Each
 * (document, threshold, date) is reported once.
 */
export function sendExpiryReminders(db: Db, now: number = Date.now()): { workspaces: number; documents: number } {
  const today = todayIso(now);
  const workspaces = db.prepare('SELECT * FROM workspaces').all() as WorkspaceRow[];
  const seen = db.prepare('SELECT 1 FROM expiry_notifications WHERE item_id = ? AND kind = ? AND expires_on = ?');
  const mark = db.prepare('INSERT OR IGNORE INTO expiry_notifications (item_id, kind, expires_on, sent_at) VALUES (?, ?, ?, ?)');
  let notifiedWorkspaces = 0;
  let documents = 0;

  for (const ws of workspaces) {
    if (!limitsFor(ws, now).expiryTracking) continue;
    db.transaction(() => {
      const fresh = listExpiry(db, ws.id, 'all', today)
        .map((r) => ({ row: r, kind: reminderKind(r.days_left) }))
        .filter(({ row, kind }) => !seen.get(row.item_id, kind, row.expires_on));
      if (fresh.length === 0) return;
      for (const owner of listOwners(db, ws.id)) {
        const ko = owner.locale === 'ko';
        const lines = fresh.map(({ row }) => {
          const when = row.days_left < 0 ? (ko ? `만료됨 (${row.expires_on})` : `EXPIRED on ${row.expires_on}`) : ko ? `${row.days_left}일 후 만료 (${row.expires_on})` : `expires in ${row.days_left} day(s) (${row.expires_on})`;
          return `${row.company_name} — ${row.document}: ${when}`;
        });
        queueEmail(db, { workspaceId: ws.id, to: owner.email, template: 'expiry_digest', locale: owner.locale, vars: { workspaceName: ws.name, lines, link: `${getAppUrl()}/dashboard/expiry` } });
      }
      for (const { row, kind } of fresh) mark.run(row.item_id, kind, row.expires_on, now);
      notifiedWorkspaces += 1;
      documents += fresh.length;
    })();
  }
  return { workspaces: notifiedWorkspaces, documents };
}
