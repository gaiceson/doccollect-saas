import type { Db } from '../db';
import type { Locale } from '../types';
import { renderEmail, type EmailTemplate, type EmailVars } from './templates';

type Env = Record<string, string | undefined>;

export const MAX_EMAIL_ATTEMPTS = 5;
/**
 * Claim lease. A "queued" row whose last attempt started longer ago than this was
 * stranded by a restart mid-delivery and may be claimed again by the retry job.
 * Must stay well above the delivery timeout.
 */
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
  /** Attempt number this worker holds the claim for. */
  attempts: number;
}

/**
 * Atomically takes a retryable row for one attempt. Returns the attempt number,
 * or null when another worker holds it, it was already sent, or it is exhausted.
 */
function claim(db: Db, id: number, now: number): number | null {
  const res = db
    .prepare(
      `UPDATE email_outbox SET status = 'queued', attempts = attempts + 1, attempted_at = ?
       WHERE id = ? AND attempts < ? AND (status = 'failed' OR (status = 'queued' AND COALESCE(attempted_at, created_at) < ?))
       RETURNING attempts`,
    )
    .get(now, id, MAX_EMAIL_ATTEMPTS, now - STRANDED_AFTER_MS) as { attempts: number } | undefined;
  return res?.attempts ?? null;
}

/**
 * One delivery attempt for a row the caller has claimed. The outcome is persisted only
 * while that claim is still current, so a worker that outlived its lease can never
 * overwrite a later attempt's result. Never throws.
 */
async function deliver(db: Db, row: OutboxRow, env: Env, fetchImpl: typeof fetch): Promise<boolean> {
  const mine = `id = ? AND status = 'queued' AND attempts = ?`;
  try {
    const res = await fetchImpl('https://api.resend.com/emails', {
      method: 'POST',
      headers: { Authorization: `Bearer ${env.RESEND_API_KEY}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ from: env.EMAIL_FROM, to: [row.to_email], subject: row.subject, text: row.body }),
      signal: AbortSignal.timeout(10_000),
    });
    if (!res.ok) throw new Error(`Resend responded ${res.status}`);
    db.prepare(`UPDATE email_outbox SET status = 'sent', error = NULL WHERE ${mine}`).run(row.id, row.attempts);
    return true;
  } catch (e) {
    db.prepare(`UPDATE email_outbox SET status = 'failed', error = ? WHERE ${mine}`).run(String(e).slice(0, 500), row.id, row.attempts);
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
  const now = Date.now();
  // With resend the row is born already claimed for its first attempt.
  const id = Number(
    db
      .prepare(`INSERT INTO email_outbox (workspace_id, to_email, template, locale, subject, body, status, attempts, attempted_at, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`)
      .run(msg.workspaceId, msg.to, msg.template, msg.locale, subject, body, mode === 'resend' ? 'queued' : 'logged', mode === 'resend' ? 1 : 0, mode === 'resend' ? now : null, now).lastInsertRowid,
  );
  if (mode === 'resend') void deliver(db, { id, to_email: msg.to, subject, body, attempts: 1 }, env, fetchImpl);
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
       WHERE attempts < ? AND created_at > ? AND (status = 'failed' OR (status = 'queued' AND COALESCE(attempted_at, created_at) < ?))
       ORDER BY id LIMIT 200`,
    )
    .all(MAX_EMAIL_ATTEMPTS, now - RETRY_WINDOW_MS, now - STRANDED_AFTER_MS) as Omit<OutboxRow, 'attempts'>[];
  for (const candidate of rows) {
    // Overlapping runs select the same candidates; only the one that wins the claim sends.
    const attempts = claim(db, candidate.id, now);
    if (attempts === null) continue;
    const row = { ...candidate, attempts };
    if (await deliver(db, row, env, fetchImpl)) result.sent += 1;
    else result.failed += 1;
  }
  return result;
}
