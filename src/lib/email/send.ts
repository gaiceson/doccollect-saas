import type { Db } from '../db';
import type { Locale } from '../types';
import { renderEmail, type EmailTemplate, type EmailVars } from './templates';

type Env = Record<string, string | undefined>;

function driver(env: Env): 'resend' | 'log' {
  return (env.EMAIL_DRIVER ?? 'log').trim().toLowerCase() === 'resend' && env.RESEND_API_KEY && env.EMAIL_FROM ? 'resend' : 'log';
}

async function deliverViaResend(db: Db, id: number, msg: { to: string; subject: string; body: string }, env: Env): Promise<void> {
  try {
    const res = await fetch('https://api.resend.com/emails', {
      method: 'POST',
      headers: { Authorization: `Bearer ${env.RESEND_API_KEY}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ from: env.EMAIL_FROM, to: [msg.to], subject: msg.subject, text: msg.body }),
      signal: AbortSignal.timeout(10_000),
    });
    if (!res.ok) throw new Error(`Resend responded ${res.status}`);
    db.prepare(`UPDATE email_outbox SET status = 'sent' WHERE id = ?`).run(id);
  } catch (e) {
    db.prepare(`UPDATE email_outbox SET status = 'failed', error = ? WHERE id = ?`).run(String(e).slice(0, 500), id);
    console.error(`[doccollect:email] delivery failed for outbox #${id}:`, e);
  }
}

/**
 * Renders an email in the recipient's language and records it in
 * `email_outbox`. With EMAIL_DRIVER=resend it is also delivered in the
 * background; delivery failures never fail the user's request.
 */
export function queueEmail<K extends EmailTemplate>(
  db: Db,
  msg: { workspaceId: string | null; to: string; template: K; locale: Locale; vars: EmailVars[K] },
  env: Env = process.env,
): number {
  const { subject, body } = renderEmail(msg.template, msg.locale, msg.vars);
  const mode = driver(env);
  const id = Number(
    db
      .prepare(`INSERT INTO email_outbox (workspace_id, to_email, template, locale, subject, body, status, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)`)
      .run(msg.workspaceId, msg.to, msg.template, msg.locale, subject, body, mode === 'resend' ? 'queued' : 'logged', Date.now()).lastInsertRowid,
  );
  if (mode === 'resend') void deliverViaResend(db, id, { to: msg.to, subject, body }, env);
  else if (env.NODE_ENV !== 'test') console.info(`[doccollect:email] (log driver) to=${msg.to} subject="${subject}"`);
  return id;
}
