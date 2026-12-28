import type { Db } from './db';
import type { Actor, AuditRow } from './types';

export type AuditAction =
  | 'workspace.created'
  | 'workspace.branding_updated'
  | 'recipient.created'
  | 'recipient.deleted'
  | 'template.created'
  | 'template.deleted'
  | 'request.created'
  | 'request.archived'
  | 'request.link_regenerated'
  | 'request.invite_sent'
  | 'document.uploaded'
  | 'document.approved'
  | 'document.rejected'
  | 'billing.plan_changed'
  | 'account.social_linked';

export function logAudit(
  db: Db,
  entry: { workspaceId: string; actor: Actor; action: AuditAction; entityType: string; entityId: string; detail?: string; now?: number },
): void {
  db.prepare(
    `INSERT INTO audit_logs (workspace_id, actor_type, actor_label, action, entity_type, entity_id, detail, ip, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
  ).run(
    entry.workspaceId,
    entry.actor.type,
    entry.actor.label.slice(0, 200),
    entry.action,
    entry.entityType,
    entry.entityId,
    (entry.detail ?? '').slice(0, 1000),
    entry.actor.ip ?? null,
    entry.now ?? Date.now(),
  );
}

export function listAudit(db: Db, workspaceId: string, limit = 200): AuditRow[] {
  return db.prepare('SELECT * FROM audit_logs WHERE workspace_id = ? ORDER BY id DESC LIMIT ?').all(workspaceId, limit) as AuditRow[];
}
