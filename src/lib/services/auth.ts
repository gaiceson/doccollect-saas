import { randomBytes } from 'node:crypto';
import type { Db } from '../db';
import { AppError } from '../errors';
import { allowSignup } from '../env';
import { newId } from '../ids';
import { logAudit } from '../audit';
import { sha256Hex } from '../tokens';
import { normalizeEmail, requireText } from '../validate';
import { dummyHash, hashPassword, MAX_PASSWORD_LENGTH, MIN_PASSWORD_LENGTH, verifyPassword } from '../auth/password';
import { seedDefaultTemplates } from './templates';
import type { AuthContext, Locale, UserRow, WorkspaceRow } from '../types';

export const SESSION_TTL_MS = 30 * 24 * 60 * 60 * 1000;

export interface SignupInput {
  email: unknown;
  password: unknown;
  name: unknown;
  workspaceName: unknown;
  locale: Locale;
}

/**
 * Creates a user together with their own workspace and starter templates.
 * `force` bypasses ALLOW_SIGNUP and is only used by the seed script.
 */
export async function signup(db: Db, input: SignupInput, opts: { force?: boolean; env?: Record<string, string | undefined> } = {}): Promise<{ userId: string; workspaceId: string }> {
  if (!opts.force && !allowSignup(opts.env)) throw new AppError('signup_disabled');
  const email = normalizeEmail(input.email);
  const name = requireText(input.name, 100);
  const workspaceName = requireText(input.workspaceName, 100);
  const password = typeof input.password === 'string' ? input.password : '';
  if (password.length < MIN_PASSWORD_LENGTH) throw new AppError('password_too_short');
  if (password.length > MAX_PASSWORD_LENGTH) throw new AppError('invalid_input');
  if (db.prepare('SELECT 1 FROM users WHERE email = ?').get(email)) throw new AppError('email_taken');

  const passwordHash = await hashPassword(password);
  try {
    return db.transaction(() => insertAccount(db, { email, name, workspaceName, passwordHash, locale: input.locale }))();
  } catch (e) {
    // Lost a race with a concurrent signup for the same address.
    if (e instanceof Error && /UNIQUE constraint failed: users\.email/.test(e.message)) throw new AppError('email_taken');
    throw e;
  }
}

/**
 * Inserts an owner with their own workspace and starter templates. Must run inside a
 * transaction; the caller has validated the fields and decides how the account signs in.
 */
export function insertAccount(
  db: Db,
  a: { email: string; name: string; workspaceName: string; passwordHash: string; locale: Locale },
  now: number = Date.now(),
): { userId: string; workspaceId: string } {
  const userId = newId();
  const workspaceId = newId();
  db.prepare('INSERT INTO workspaces (id, name, created_at) VALUES (?, ?, ?)').run(workspaceId, a.workspaceName, now);
  db.prepare('INSERT INTO users (id, workspace_id, email, name, password_hash, role, locale, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)').run(
    userId,
    workspaceId,
    a.email,
    a.name,
    a.passwordHash,
    'owner',
    a.locale,
    now,
  );
  seedDefaultTemplates(db, workspaceId, a.locale, now);
  logAudit(db, { workspaceId, actor: { type: 'user', label: a.email, userId }, action: 'workspace.created', entityType: 'workspace', entityId: workspaceId, detail: a.workspaceName, now });
  return { userId, workspaceId };
}

/** Verifies credentials. Unknown email and wrong password are indistinguishable (message and timing). */
export async function login(db: Db, emailRaw: unknown, passwordRaw: unknown): Promise<UserRow> {
  const email = typeof emailRaw === 'string' ? emailRaw.trim().toLowerCase() : '';
  const password = typeof passwordRaw === 'string' ? passwordRaw.slice(0, MAX_PASSWORD_LENGTH + 1) : '';
  const user = db.prepare('SELECT * FROM users WHERE email = ?').get(email) as UserRow | undefined;
  const ok = await verifyPassword(password, user?.password_hash ?? (await dummyHash()));
  if (!user || !ok) throw new AppError('invalid_credentials');
  return user;
}

/** Issues a session. Only the SHA-256 of the token is stored; the raw token lives solely in the cookie. */
export function createSession(db: Db, userId: string, now: number = Date.now()): { token: string; expiresAt: number } {
  const token = randomBytes(32).toString('base64url');
  const expiresAt = now + SESSION_TTL_MS;
  db.prepare('INSERT INTO sessions (id, token_hash, user_id, expires_at, created_at) VALUES (?, ?, ?, ?, ?)').run(newId(), sha256Hex(token), userId, expiresAt, now);
  db.prepare('DELETE FROM sessions WHERE expires_at < ?').run(now);
  return { token, expiresAt };
}

export function getSessionContext(db: Db, token: string | undefined, now: number = Date.now()): AuthContext | null {
  if (!token || token.length > 200) return null;
  const user = db
    .prepare('SELECT u.* FROM sessions s JOIN users u ON u.id = s.user_id WHERE s.token_hash = ? AND s.expires_at > ?')
    .get(sha256Hex(token), now) as UserRow | undefined;
  if (!user) return null;
  const workspace = db.prepare('SELECT * FROM workspaces WHERE id = ?').get(user.workspace_id) as WorkspaceRow | undefined;
  return workspace ? { user, workspace } : null;
}

export function destroySession(db: Db, token: string | undefined): void {
  if (token) db.prepare('DELETE FROM sessions WHERE token_hash = ?').run(sha256Hex(token));
}

export function getWorkspace(db: Db, workspaceId: string): WorkspaceRow | null {
  return (db.prepare('SELECT * FROM workspaces WHERE id = ?').get(workspaceId) as WorkspaceRow | undefined) ?? null;
}

/** Workspace members who receive operational notifications. */
export function listOwners(db: Db, workspaceId: string): UserRow[] {
  return db.prepare('SELECT * FROM users WHERE workspace_id = ? ORDER BY created_at').all(workspaceId) as UserRow[];
}
