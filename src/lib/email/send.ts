import type { Db } from '../db';
import type { Locale } from '../types';
import { renderEmail, type EmailTemplate, type EmailVars } from './templates';

type Env = Record<string, string | undefined>;

export const MAX_EMAIL_ATTEMPTS = 5;
/** A "queued" row older than this was stranded by a restart mid-delivery and is picked up by the retry job. */
const STRANDED_AFTER_MS = 2 * 60 * 1000;
const RETRY_WINDOW_MS = 7 * 24 * 60 * 60 * 1000;

function driver(env: Env): 'resend' | 'log' {
  return (env.EMAIL_DRIVER ?? 'log').trim().toLowerCase() === 'resend' && env.RESEND_API_KEY && env.EMAIL_FROM ? 'resend' : 'log';
}

interface OutboxRow {
  id: number;
  to_email: string;
  subject: string;
  body: string;
}

/** One delivery attempt. The outcome is persisted on the outbox row; it never throws. */
async function deliver(db: Db, row: OutboxRow, env: Env, fetchImpl: typeof fetch): Promise<boolean> {
  db.prepare('UPDATE email_outbox SET attempts = attempts + 1 WHERE id = ?').run(row.id);
  try {
    const res = await fetchImpl('https://api.resend.com/emails', {
      method: 'POST',
      headers: { Authorization: `Bearer ${env.RESEND_API_KEY}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ from: env.EMAIL_FROM, to: [row.to_email], subject: row.subject, text: row.body }),
      signal: AbortSignal.timeout(10_000),
    });
    if (!res.ok) throw new Error(`Resend responded ${res.status}`);
    db.prepare(`UPDATE email_outbox SET status = 'sent', error = NULL WHERE id = ?`).run(row.id);
    return true;
  } catch (e) {
    db.prepare(`UPDATE email_outbox SET status = 'failed', error = ? WHERE id = ?`).run(String(e).slice(0, 500), row.id);
    console.error(`[doccollect:email] delivery failed for outbox #${row.id}:`, e);
    return false;
  }
}

/**
 * Renders an email in the recipient's language and records it in
 * `email_outbox`. With EMAIL_DRIVER=resend it is also delivered in the
 * background; a failed delivery never fails the user's request and is retried
 * later by `retryPendingEmails` (the outbox is the source of truth).
 */
export function queueEmail<K extends EmailTemplate>(
  db: Db,
  msg: { workspaceId: string | null; to: string; template: K; locale: Locale; vars: EmailVars[K] },
  env: Env = process.env,
  fetchImpl: typeof fetch = fetch,
): number {
  const { subject, body } = renderEmail(msg.template, msg.locale, msg.vars);
  const mode = driver(env);
  const id = Number(
    db
      .prepare(`INSERT INTO email_outbox (workspace_id, to_email, template, locale, subject, body, status, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)`)
      .run(msg.workspaceId, msg.to, msg.template, msg.locale, subject, body, mode === 'resend' ? 'queued' : 'logged', Date.now()).lastInsertRowid,
  );
  if (mode === 'resend') void deliver(db, { id, to_email: msg.to, subject, body }, env, fetchImpl);
  else if (env.NODE_ENV !== 'test') console.info(`[doccollect:email] (log driver) to=${msg.to} subject="${subject}"`);
  return id;
}

/**
 * Re-attempts emails that failed (provider outage) or were stranded in
 * "queued" (process restarted mid-send). Called by the daily cron job, so a
 * transient failure can never silently swallow an invitation or an expiry
 * reminder. Gives up after MAX_EMAIL_ATTEMPTS or seven days.
 */
export async function retryPendingEmails(db: Db, env: Env = process.env, fetchImpl: typeof fetch = fetch, now: number = Date.now()): Promise<{ sent: number; failed: number }> {
  const result = { sent: 0, failed: 0 };
  if (driver(env) !== 'resend') return result;
  const rows = db
    .prepare(
      `SELECT id, to_email, subject, body FROM email_outbox
       WHERE attempts < ? AND created_at > ? AND (status = 'failed' OR (status = 'queued' AND created_at < ?))
       ORDER BY id LIMIT 200`,
    )
    .all(MAX_EMAIL_ATTEMPTS, now - RETRY_WINDOW_MS, now - STRANDED_AFTER_MS) as OutboxRow[];
  for (const row of rows) {
    if (await deliver(db, row, env, fetchImpl)) result.sent += 1;
    else result.failed += 1;
  }
  return result;
}
