import { isIP } from 'node:net';
import type { Db } from './db';

/**
 * Client IP behind Cloudflare Tunnel. `CF-Connecting-IP` is set by Cloudflare's
 * edge and wins; `X-Forwarded-For` (left-most hop) is the fallback for direct
 * or other-proxy traffic. Anything that is not a literal IP is discarded.
 */
export function clientIp(headers: { get(name: string): string | null }): string {
  const cf = headers.get('cf-connecting-ip')?.trim();
  if (cf && isIP(cf)) return cf;
  const xff = headers.get('x-forwarded-for')?.split(',')[0]?.trim();
  if (xff && isIP(xff)) return xff;
  return 'unknown';
}

export interface RateLimitResult {
  ok: boolean;
  remaining: number;
  retryAfterSec: number;
}

/**
 * Fixed-window counter persisted in SQLite, so limits hold across restarts
 * and across every Next.js worker sharing the database file.
 */
export function rateLimit(db: Db, key: string, limit: number, windowSec: number, now: number = Date.now()): RateLimitResult {
  const windowMs = windowSec * 1000;
  return db.transaction((): RateLimitResult => {
    const row = db.prepare('SELECT count, window_start FROM rate_limits WHERE key = ?').get(key) as { count: number; window_start: number } | undefined;
    if (!row || now - row.window_start >= windowMs) {
      db.prepare(
        'INSERT INTO rate_limits (key, count, window_start) VALUES (?, 1, ?) ON CONFLICT(key) DO UPDATE SET count = 1, window_start = excluded.window_start',
      ).run(key, now);
      return { ok: true, remaining: limit - 1, retryAfterSec: 0 };
    }
    if (row.count >= limit) {
      return { ok: false, remaining: 0, retryAfterSec: Math.max(1, Math.ceil((row.window_start + windowMs - now) / 1000)) };
    }
    db.prepare('UPDATE rate_limits SET count = count + 1 WHERE key = ?').run(key);
    return { ok: true, remaining: limit - row.count - 1, retryAfterSec: 0 };
  })();
}

/** Drops counters whose window ended more than a day ago. */
export function pruneRateLimits(db: Db, now: number = Date.now()): number {
  return db.prepare('DELETE FROM rate_limits WHERE window_start < ?').run(now - 24 * 60 * 60 * 1000).changes;
}

/** Named policies: [max hits, window seconds]. */
export const LIMITS = {
  loginIp: [20, 15 * 60],
  loginEmail: [10, 15 * 60],
  oauthIp: [30, 15 * 60],
  signupIp: [20, 60 * 60],
  uploadIp: [60, 10 * 60],
  uploadRequest: [120, 60 * 60],
  /** Re-sent invitation emails per request, so a recipient cannot be mail-bombed. */
  inviteResend: [5, 60 * 60],
} as const satisfies Record<string, readonly [number, number]>;

export function hit(db: Db, policy: keyof typeof LIMITS, subject: string, now?: number): RateLimitResult {
  const [limit, windowSec] = LIMITS[policy];
  return rateLimit(db, `${policy}:${subject}`, limit, windowSec, now);
}
