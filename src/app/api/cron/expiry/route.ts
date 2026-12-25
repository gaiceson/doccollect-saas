import { timingSafeEqual } from 'node:crypto';
import { getDb } from '@/lib/db';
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
  const reminders = sendExpiryReminders(db);
  return Response.json({ ok: true, reminders, prunedRateLimits: pruneRateLimits(db) });
}
