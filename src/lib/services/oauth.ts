import { randomBytes } from 'node:crypto';
import type { Db } from '../db';
import { AppError } from '../errors';
import { allowSignup } from '../env';
import { logAudit } from '../audit';
import { hashPassword } from '../auth/password';
import type { OAuthProfile } from '../auth/oauth';
import { normalizeEmail } from '../validate';
import { insertAccount } from './auth';
import type { Locale, UserRow } from '../types';

export interface OAuthSignIn {
  userId: string;
  /**
   * `login`: returning social user. `created`: new account + workspace.
   * `linked`: the identity was attached to an existing account with the same email.
   */
  outcome: 'login' | 'created' | 'linked';
  /** True when linking turned off the account's previous password (see below). */
  passwordDisabled: boolean;
}

/** A password nobody knows: social-only accounts cannot be entered through the password form. */
const unusablePasswordHash = () => hashPassword(randomBytes(32).toString('base64url'));

/**
 * Resolves a provider profile to a DocCollect user.
 *
 *  1. Known provider account → that user. The email is not consulted, so a changed
 *     address at the provider can never move someone into another account.
 *  2. Otherwise the provider must vouch for the email (`emailVerified`); an unverified
 *     address neither creates nor links anything.
 *  3. Existing account with that email → link it. Password sign-ups are not
 *     email-verified, so the first time ownership is proven this way the old password
 *     and every existing session are revoked: whoever registered the address before
 *     its owner showed up cannot stay inside the account.
 *  4. No account → create user + workspace (subject to ALLOW_SIGNUP).
 */
export async function signInWithOAuth(
  db: Db,
  profile: OAuthProfile,
  opts: { locale: Locale; workspaceName: (ownerName: string) => string; ip?: string | null; env?: Record<string, string | undefined>; now?: number },
): Promise<OAuthSignIn> {
  const now = opts.now ?? Date.now();
  const linked = db.prepare('SELECT user_id FROM oauth_accounts WHERE provider = ? AND provider_user_id = ?').get(profile.provider, profile.providerUserId) as
    | { user_id: string }
    | undefined;
  if (linked) return { userId: linked.user_id, outcome: 'login', passwordDisabled: false };

  if (!profile.email || !profile.emailVerified) throw new AppError('oauth_email');
  let email: string;
  try {
    email = normalizeEmail(profile.email);
  } catch {
    throw new AppError('oauth_email');
  }

  const freshHash = await unusablePasswordHash();
  const link = db.prepare('INSERT INTO oauth_accounts (provider, provider_user_id, user_id, email, created_at) VALUES (?, ?, ?, ?, ?)');

  return db
    .transaction((): OAuthSignIn => {
      // Re-check inside the write transaction: a concurrent callback may have won.
      const again = db.prepare('SELECT user_id FROM oauth_accounts WHERE provider = ? AND provider_user_id = ?').get(profile.provider, profile.providerUserId) as
        | { user_id: string }
        | undefined;
      if (again) return { userId: again.user_id, outcome: 'login', passwordDisabled: false };

      const user = db.prepare('SELECT * FROM users WHERE email = ?').get(email) as UserRow | undefined;
      if (user) {
        const proven = Boolean(db.prepare('SELECT 1 FROM oauth_accounts WHERE user_id = ?').get(user.id));
        link.run(profile.provider, profile.providerUserId, user.id, email, now);
        if (!proven) {
          db.prepare('UPDATE users SET password_hash = ? WHERE id = ?').run(freshHash, user.id);
          db.prepare('DELETE FROM sessions WHERE user_id = ?').run(user.id);
        }
        logAudit(db, {
          workspaceId: user.workspace_id,
          actor: { type: 'user', label: email, userId: user.id, ip: opts.ip },
          action: 'account.social_linked',
          entityType: 'user',
          entityId: user.id,
          detail: proven ? profile.provider : `${profile.provider} (password sign-in turned off)`,
          now,
        });
        return { userId: user.id, outcome: 'linked', passwordDisabled: !proven };
      }

      if (!allowSignup(opts.env)) throw new AppError('signup_disabled');
      const name = (profile.name ?? email.split('@')[0] ?? email).replace(/\s+/g, ' ').trim().slice(0, 100) || email;
      const { userId } = insertAccount(db, { email, name, workspaceName: opts.workspaceName(name).slice(0, 100), passwordHash: freshHash, locale: opts.locale }, now);
      link.run(profile.provider, profile.providerUserId, userId, email, now);
      return { userId, outcome: 'created', passwordDisabled: false };
    })
    .immediate();
}
