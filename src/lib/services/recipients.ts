import type { Db } from '../db';
import { AppError } from '../errors';
import { newId } from '../ids';
import { logAudit } from '../audit';
import { limitsFor } from '../plans';
import { normalizeEmail, requireText } from '../validate';
import type { Actor, Locale, RecipientRow, WorkspaceRow } from '../types';

export type RecipientListRow = RecipientRow & { request_count: number };

export function listRecipients(db: Db, workspaceId: string): RecipientListRow[] {
  return db
    .prepare(
      `SELECT r.*, (SELECT COUNT(*) FROM requests q WHERE q.recipient_id = r.id) AS request_count
       FROM recipients r WHERE r.workspace_id = ? ORDER BY r.created_at DESC, r.company_name`,
    )
    .all(workspaceId) as RecipientListRow[];
}

export function getRecipient(db: Db, workspaceId: string, recipientId: string): RecipientRow | null {
  return (db.prepare('SELECT * FROM recipients WHERE id = ? AND workspace_id = ?').get(recipientId, workspaceId) as RecipientRow | undefined) ?? null;
}

export function countRecipients(db: Db, workspaceId: string): number {
  return (db.prepare('SELECT COUNT(*) AS n FROM recipients WHERE workspace_id = ?').get(workspaceId) as { n: number }).n;
}

export function createRecipient(
  db: Db,
  workspace: WorkspaceRow,
  actor: Actor,
  input: { companyName: unknown; contactName: unknown; email: unknown; locale: Locale },
): string {
  const companyName = requireText(input.companyName, 120);
  const contactName = requireText(input.contactName, 120);
  const email = normalizeEmail(input.email);
  // IMMEDIATE: take the write lock before counting so concurrent creates cannot both slip under the limit.
  return db
    .transaction(() => {
      if (countRecipients(db, workspace.id) >= limitsFor(workspace).recipients) throw new AppError('limit_recipients');
      const id = newId();
      db.prepare('INSERT INTO recipients (id, workspace_id, company_name, contact_name, email, locale, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)').run(
        id,
        workspace.id,
        companyName,
        contactName,
        email,
        input.locale,
        Date.now(),
      );
      logAudit(db, { workspaceId: workspace.id, actor, action: 'recipient.created', entityType: 'recipient', entityId: id, detail: `${companyName} <${email}>` });
      return id;
    })
    .immediate();
}

/** Recipients with request history cannot be deleted; that history is part of the audit trail. */
export function deleteRecipient(db: Db, workspaceId: string, actor: Actor, recipientId: string): void {
  db.transaction(() => {
    const r = getRecipient(db, workspaceId, recipientId);
    if (!r) throw new AppError('not_found');
    const used = db.prepare('SELECT 1 FROM requests WHERE recipient_id = ? LIMIT 1').get(recipientId);
    if (used) throw new AppError('recipient_has_requests');
    db.prepare('DELETE FROM recipients WHERE id = ? AND workspace_id = ?').run(recipientId, workspaceId);
    logAudit(db, { workspaceId, actor, action: 'recipient.deleted', entityType: 'recipient', entityId: recipientId, detail: `${r.company_name} <${r.email}>` });
  }).immediate();
}
