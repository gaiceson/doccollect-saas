import { createHash, createHmac, randomBytes, timingSafeEqual } from 'node:crypto';
import type { Db } from './db';

/** SHA-256 hex. Session tokens are only ever persisted in this form. */
export function sha256Hex(input: string | Buffer): string {
  return createHash('sha256').update(input).digest('hex');
}

/**
 * Signing secret for magic links. Uses APP_SECRET when it is strong enough,
 * otherwise a random secret generated once and kept in the database, so the
 * app never runs with a guessable default.
 */
export function getSecret(db: Db, env: Record<string, string | undefined> = process.env): string {
  const fromEnv = env.APP_SECRET ?? '';
  if (fromEnv.length >= 32) return fromEnv;
  const row = db.prepare(`SELECT value FROM app_meta WHERE key = 'secret'`).get() as { value: string } | undefined;
  if (row) return row.value;
  const generated = randomBytes(48).toString('base64url');
  db.prepare(`INSERT OR IGNORE INTO app_meta (key, value) VALUES ('secret', ?)`).run(generated);
  return (db.prepare(`SELECT value FROM app_meta WHERE key = 'secret'`).get() as { value: string }).value;
}

function sign(secret: string, requestId: string, version: number): string {
  return createHmac('sha256', secret).update(`request:${requestId}:${version}`).digest('base64url');
}

/**
 * Magic-link token = `<requestId>.<HMAC(secret, requestId, tokenVersion)>`.
 * Nothing token-shaped is stored: the link can be re-derived for the owner at
 * any time, and bumping `token_version` revokes every previously issued link.
 */
export function signRequestToken(secret: string, requestId: string, version: number): string {
  return `${requestId}.${sign(secret, requestId, version)}`;
}

const TOKEN_RE = /^([A-Za-z0-9_-]{22})\.([A-Za-z0-9_-]{43})$/;

export function parseRequestToken(token: string): { requestId: string; signature: string } | null {
  const m = TOKEN_RE.exec(token);
  return m ? { requestId: m[1]!, signature: m[2]! } : null;
}

export function verifyRequestToken(secret: string, token: string, version: number): boolean {
  const parsed = parseRequestToken(token);
  if (!parsed) return false;
  const expected = Buffer.from(sign(secret, parsed.requestId, version));
  const actual = Buffer.from(parsed.signature);
  return expected.length === actual.length && timingSafeEqual(expected, actual);
}
