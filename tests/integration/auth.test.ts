import Database from 'better-sqlite3';
import { beforeEach, describe, expect, it } from 'vitest';
import type { Db } from '@/lib/db';
import { migrate, openDb, resolveDbPath } from '@/lib/db';
import { MIGRATIONS } from '@/lib/db/schema';
import { listAudit } from '@/lib/audit';
import { createSession, destroySession, getSessionContext, login, SESSION_TTL_MS, signup } from '@/lib/services/auth';
import { listTemplates } from '@/lib/services/templates';
import { sha256Hex } from '@/lib/tokens';
import { count, expectCode, testDb } from '../helpers';

const INPUT = { email: 'Owner@Example.com', password: 'correct horse battery', name: 'Dana Kim', workspaceName: 'Haein Logistics', locale: 'en' as const };

let db: Db;
beforeEach(() => {
  db = testDb();
});

describe('database', () => {
  it('resolves DATABASE_URL in file: form', () => {
    expect(resolveDbPath('file:./.data/doccollect.db')).toMatch(/[\\/]\.data[\\/]doccollect\.db$/);
    expect(resolveDbPath('file::memory:')).toBe(':memory:');
    expect(resolveDbPath(undefined)).toMatch(/doccollect\.db$/);
  });

  it('migrates idempotently and enforces foreign keys', () => {
    const fresh = openDb(':memory:');
    const version = fresh.pragma('user_version', { simple: true });
    expect(version).toBeGreaterThanOrEqual(1);
    migrate(fresh);
    expect(fresh.pragma('user_version', { simple: true })).toBe(version);
    expect(fresh.pragma('foreign_keys', { simple: true })).toBe(1);
    const tables = (fresh.prepare(`SELECT name FROM sqlite_master WHERE type = 'table'`).all() as { name: string }[]).map((t) => t.name);
    for (const t of ['workspaces', 'users', 'sessions', 'rate_limits', 'billing_events', 'audit_logs']) expect(tables).toContain(t);
  });

  it('upgrades an existing version-1 database in place, keeping its rows', () => {
    const old = new Database(':memory:');
    old.exec(MIGRATIONS[0]!);
    old.pragma('user_version = 1');
    old.prepare(`INSERT INTO email_outbox (to_email, template, locale, subject, body, status, created_at) VALUES ('a@example.com', 't', 'en', 's', 'b', 'failed', 1)`).run();
    migrate(old);
    expect(old.pragma('user_version', { simple: true })).toBe(MIGRATIONS.length);
    expect(old.prepare('SELECT to_email, attempts, attempted_at FROM email_outbox').get()).toEqual({ to_email: 'a@example.com', attempts: 0, attempted_at: null });
  });
});

describe('signup', () => {
  it('creates a user, an isolated workspace on Free and three starter templates', async () => {
    const { userId, workspaceId } = await signup(db, INPUT);
    const user = db.prepare('SELECT * FROM users WHERE id = ?').get(userId) as { email: string; workspace_id: string; password_hash: string; role: string };
    expect(user).toMatchObject({ email: 'owner@example.com', workspace_id: workspaceId, role: 'owner' });
    expect(user.password_hash).not.toContain(INPUT.password);
    expect(db.prepare('SELECT plan FROM workspaces WHERE id = ?').get(workspaceId)).toEqual({ plan: 'free' });
    expect(listTemplates(db, workspaceId).map((t) => t.name)).toEqual(['Vendor Onboarding', 'Employee KYC', 'Tenant Screening']);
    expect(listAudit(db, workspaceId)[0]?.action).toBe('workspace.created');
  });

  it('seeds Korean templates for a Korean signup', async () => {
    const { workspaceId } = await signup(db, { ...INPUT, locale: 'ko' });
    expect(listTemplates(db, workspaceId)[0]!.items.map((i) => i.name)).toContain('사업자등록증');
  });

  it('rejects a duplicate email regardless of case', async () => {
    await signup(db, INPUT);
    await expectCode(() => signup(db, { ...INPUT, email: 'OWNER@example.COM' }), 'email_taken');
    expect(count(db, 'workspaces')).toBe(1);
  });

  it.each([
    [{ email: 'not-an-email' }, 'email_invalid'],
    [{ email: '' }, 'email_invalid'],
    [{ password: 'short' }, 'password_too_short'],
    [{ password: 'x'.repeat(201) }, 'invalid_input'],
    [{ name: '   ' }, 'name_required'],
    [{ workspaceName: '' }, 'name_required'],
    [{ workspaceName: 'w'.repeat(101) }, 'invalid_input'],
  ] as const)('validates input %j → %s', async (patch, code) => {
    await expectCode(() => signup(db, { ...INPUT, ...patch }), code);
    expect(count(db, 'users')).toBe(0);
  });

  it('honours ALLOW_SIGNUP=false but lets the seed script force it', async () => {
    await expectCode(() => signup(db, INPUT, { env: { ALLOW_SIGNUP: 'false' } }), 'signup_disabled');
    expect(count(db, 'users')).toBe(0);
    await signup(db, INPUT, { env: { ALLOW_SIGNUP: 'false' }, force: true });
    expect(count(db, 'users')).toBe(1);
  });
});

describe('login', () => {
  beforeEach(async () => {
    await signup(db, INPUT);
  });

  it('accepts the right credentials case-insensitively on email', async () => {
    expect((await login(db, '  OWNER@example.com ', INPUT.password)).email).toBe('owner@example.com');
  });

  it('gives the same error for a wrong password and an unknown email', async () => {
    await expectCode(() => login(db, INPUT.email, 'wrong password'), 'invalid_credentials');
    await expectCode(() => login(db, 'nobody@example.com', INPUT.password), 'invalid_credentials');
    await expectCode(() => login(db, undefined, undefined), 'invalid_credentials');
  });
});

describe('sessions', () => {
  it('stores only the SHA-256 of the cookie token', async () => {
    const { userId } = await signup(db, INPUT);
    const { token } = createSession(db, userId);
    const rows = db.prepare('SELECT token_hash FROM sessions').all() as { token_hash: string }[];
    expect(rows).toEqual([{ token_hash: sha256Hex(token) }]);
    expect(JSON.stringify(db.prepare('SELECT * FROM sessions').all())).not.toContain(token);
  });

  it('resolves a valid token to its user and workspace', async () => {
    const { userId, workspaceId } = await signup(db, INPUT);
    const ctx = getSessionContext(db, createSession(db, userId).token);
    expect(ctx?.user.id).toBe(userId);
    expect(ctx?.workspace.id).toBe(workspaceId);
  });

  it('rejects unknown, empty, oversized and expired tokens', async () => {
    const { userId } = await signup(db, INPUT);
    const now = 1_000_000;
    const { token, expiresAt } = createSession(db, userId, now);
    expect(expiresAt).toBe(now + SESSION_TTL_MS);
    expect(getSessionContext(db, 'forged-token', now)).toBeNull();
    expect(getSessionContext(db, undefined, now)).toBeNull();
    expect(getSessionContext(db, 'x'.repeat(500), now)).toBeNull();
    expect(getSessionContext(db, token, expiresAt - 1)).not.toBeNull();
    expect(getSessionContext(db, token, expiresAt)).toBeNull();
  });

  it('logs out only the session that was destroyed and purges expired rows', async () => {
    const { userId } = await signup(db, INPUT);
    const a = createSession(db, userId, 1000).token;
    const b = createSession(db, userId, 1000).token;
    destroySession(db, a);
    expect(getSessionContext(db, a, 2000)).toBeNull();
    expect(getSessionContext(db, b, 2000)).not.toBeNull();
    createSession(db, userId, 1000 + SESSION_TTL_MS + 1);
    expect(count(db, 'sessions')).toBe(1);
  });
});
