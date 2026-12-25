import { timingSafeEqual } from 'node:crypto';
import { getDb } from '@/lib/db';
import { retryPendingEmails } from '@/lib/email/send';
import { pruneRateLimits } from '@/lib/rate-limit';
import { sendExpiryReminders } from '@/lib/services/expiry';

export const dynamic = 'force-dynamic';

function authorized(header: string | null, secret: string): boolean {
  const expected = Buffer.from(`Bearer ${secret}`);
  const actual = Buffer.from(header ?? '');
  return expected.length === actual.length && timingSafeEqual(expected, actual);
}

/**
 * Daily maintenance, called by the VPS crontab:
 *   curl -fsS -X POST -H "Authorization: Bearer $CRON_SECRET" http://127.0.0.1:3000/api/cron/expiry
 */
export async function POST(req: Request) {
  const secret = process.env.CRON_SECRET ?? '';
  if (!secret) return Response.json({ error: 'cron_not_configured' }, { status: 503 });
  if (!authorized(req.headers.get('authorization'), secret)) return Response.json({ error: 'unauthorized' }, { status: 401 });
  const db = getDb();
  // Retry first: anything that failed on an earlier run (provider outage, restart) goes out before new mail is queued.
  const retried = await retryPendingEmails(db);
  const reminders = sendExpiryReminders(db);
  return Response.json({ ok: true, reminders, retried, prunedRateLimits: pruneRateLimits(db) });
}
