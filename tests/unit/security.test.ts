import { describe, expect, it } from 'vitest';
import { hashPassword, verifyPassword } from '@/lib/auth/password';
import { clientIp, hit, LIMITS, pruneRateLimits, rateLimit } from '@/lib/rate-limit';
import { getSecret, parseRequestToken, sha256Hex, signRequestToken, verifyRequestToken } from '@/lib/tokens';
import { newId } from '@/lib/ids';
import { count, testDb } from '../helpers';

const h = (init: Record<string, string>) => new Headers(init);

describe('password hashing', () => {
  it('verifies the right password and rejects a wrong one', async () => {
    const stored = await hashPassword('s3cret-passphrase');
    expect(stored.startsWith('scrypt$')).toBe(true);
    expect(stored).not.toContain('s3cret-passphrase');
    expect(await verifyPassword('s3cret-passphrase', stored)).toBe(true);
    expect(await verifyPassword('s3cret-passphrasE', stored)).toBe(false);
  });

  it('salts every hash differently', async () => {
    expect(await hashPassword('same')).not.toBe(await hashPassword('same'));
  });

  it.each(['', 'plaintext', 'scrypt$1$2', 'bcrypt$16384$8$1$c2FsdA$aGFzaA', 'scrypt$0$8$1$c2FsdA$aGFzaA', 'scrypt$99999999999$8$1$c2FsdA$aGFzaA'])(
    'treats malformed stored hash %j as a mismatch instead of throwing',
    async (stored) => {
      expect(await verifyPassword('anything', stored)).toBe(false);
    },
  );
});

describe('ids and hashes', () => {
  it('newId is 22 url-safe chars and unique', () => {
    const ids = new Set(Array.from({ length: 500 }, newId));
    expect(ids.size).toBe(500);
    for (const id of ids) expect(id).toMatch(/^[A-Za-z0-9_-]{22}$/);
  });

  it('sha256Hex matches the known vector', () => {
    expect(sha256Hex('abc')).toBe('ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad');
  });
});

describe('magic-link tokens', () => {
  const secret = 'k'.repeat(40);
  const id = newId();

  it('round-trips', () => {
    const token = signRequestToken(secret, id, 1);
    expect(parseRequestToken(token)?.requestId).toBe(id);
    expect(verifyRequestToken(secret, token, 1)).toBe(true);
  });

  it('is revoked by a token-version bump', () => {
    expect(verifyRequestToken(secret, signRequestToken(secret, id, 1), 2)).toBe(false);
  });

  it('rejects a signature made with another secret', () => {
    expect(verifyRequestToken(secret, signRequestToken('z'.repeat(40), id, 1), 1)).toBe(false);
  });

  it('rejects a signature transplanted onto another request id', () => {
    const sig = signRequestToken(secret, id, 1).split('.')[1];
    expect(verifyRequestToken(secret, `${newId()}.${sig}`, 1)).toBe(false);
  });

  it.each(['', 'abc', `${'a'.repeat(22)}`, `${'a'.repeat(22)}.short`, `${'a'.repeat(22)}.${'b'.repeat(43)}.x`, `../../etc/passwd.${'b'.repeat(43)}`, `${'a'.repeat(22)}.${'b'.repeat(42)}\n`])(
    'rejects malformed token %j',
    (token) => {
      expect(parseRequestToken(token)).toBeNull();
      expect(verifyRequestToken(secret, token, 1)).toBe(false);
    },
  );
});

describe('getSecret', () => {
  it('prefers a strong APP_SECRET', () => {
    expect(getSecret(testDb(), { APP_SECRET: 's'.repeat(32) })).toBe('s'.repeat(32));
  });

  it('generates and persists a secret when APP_SECRET is missing or weak', () => {
    const db = testDb();
    const first = getSecret(db, { APP_SECRET: 'weak' });
    expect(first.length).toBeGreaterThanOrEqual(48);
    expect(first).not.toBe('weak');
    expect(getSecret(db, {})).toBe(first);
    expect(count(db, 'app_meta')).toBe(1);
  });
});

describe('clientIp (Cloudflare Tunnel)', () => {
  it('prefers CF-Connecting-IP over X-Forwarded-For', () => {
    expect(clientIp(h({ 'cf-connecting-ip': '198.51.100.9', 'x-forwarded-for': '10.0.0.1, 10.0.0.2' }))).toBe('198.51.100.9');
  });
  it('falls back to the first X-Forwarded-For hop', () => {
    expect(clientIp(h({ 'x-forwarded-for': ' 203.0.113.5 , 10.0.0.2' }))).toBe('203.0.113.5');
  });
  it('accepts IPv6', () => {
    expect(clientIp(h({ 'cf-connecting-ip': '2001:db8::1' }))).toBe('2001:db8::1');
  });
  it('ignores a non-IP CF header and uses the fallback', () => {
    expect(clientIp(h({ 'cf-connecting-ip': 'evil"; DROP', 'x-forwarded-for': '203.0.113.5' }))).toBe('203.0.113.5');
  });
  it('returns "unknown" when nothing usable is present', () => {
    expect(clientIp(h({}))).toBe('unknown');
    expect(clientIp(h({ 'x-forwarded-for': 'not-an-ip' }))).toBe('unknown');
  });
});

describe('rateLimit (DB-backed fixed window)', () => {
  it('allows up to the limit, then blocks with a retry hint', () => {
    const db = testDb();
    const t0 = 1_000_000;
    expect(rateLimit(db, 'k', 3, 60, t0)).toEqual({ ok: true, remaining: 2, retryAfterSec: 0 });
    expect(rateLimit(db, 'k', 3, 60, t0 + 1000).remaining).toBe(1);
    expect(rateLimit(db, 'k', 3, 60, t0 + 2000).remaining).toBe(0);
    const blocked = rateLimit(db, 'k', 3, 60, t0 + 10_000);
    expect(blocked.ok).toBe(false);
    expect(blocked.retryAfterSec).toBe(50);
  });

  it('does not count blocked attempts and resets after the window', () => {
    const db = testDb();
    for (let i = 0; i < 5; i++) rateLimit(db, 'k', 2, 60, 1000 + i);
    expect((db.prepare(`SELECT count FROM rate_limits WHERE key = 'k'`).get() as { count: number }).count).toBe(2);
    expect(rateLimit(db, 'k', 2, 60, 1000 + 60_000).ok).toBe(true);
  });

  it('keeps keys independent', () => {
    const db = testDb();
    expect(rateLimit(db, 'a', 1, 60, 0).ok).toBe(true);
    expect(rateLimit(db, 'a', 1, 60, 1).ok).toBe(false);
    expect(rateLimit(db, 'b', 1, 60, 1).ok).toBe(true);
  });

  it('persists counters in the rate_limits table and prunes stale ones', () => {
    const db = testDb();
    const now = Date.now();
    rateLimit(db, 'old', 5, 60, now - 3 * 24 * 60 * 60 * 1000);
    rateLimit(db, 'fresh', 5, 60, now);
    expect(pruneRateLimits(db, now)).toBe(1);
    expect(count(db, 'rate_limits')).toBe(1);
  });

  it('applies the named login policy per subject', () => {
    const db = testDb();
    const [limit] = LIMITS.loginEmail;
    for (let i = 0; i < limit; i++) expect(hit(db, 'loginEmail', 'a@example.com', 5).ok).toBe(true);
    expect(hit(db, 'loginEmail', 'a@example.com', 5).ok).toBe(false);
    expect(hit(db, 'loginEmail', 'b@example.com', 5).ok).toBe(true);
    expect(hit(db, 'loginIp', 'a@example.com', 5).ok).toBe(true);
  });
});
