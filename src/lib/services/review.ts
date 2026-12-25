import type { Db } from '../db';
import { AppError } from '../errors';
import { logAudit } from '../audit';
import { requireText } from '../validate';
import { queueEmail } from '../email/send';
import { portalLink } from './requests';
import type { Actor, RecipientRow, RequestItemRow, RequestRow, WorkspaceRow } from '../types';

interface ReviewTarget {
  item: RequestItemRow;
  request: RequestRow;
}

function loadTarget(db: Db, workspaceId: string, itemId: string): ReviewTarget {
  const item = db.prepare('SELECT * FROM request_items WHERE id = ? AND workspace_id = ?').get(itemId, workspaceId) as RequestItemRow | undefined;
  if (!item) throw new AppError('not_found');
  const request = db.prepare('SELECT * FROM requests WHERE id = ? AND workspace_id = ?').get(item.request_id, workspaceId) as RequestRow;
  return { item, request };
}

/** Uploaded → Approved. Returns the request id for redirects. */
export function approveItem(db: Db, workspaceId: string, actor: Actor, itemId: string): string {
  return db.transaction(() => {
    const { item, request } = loadTarget(db, workspaceId, itemId);
    if (item.status !== 'uploaded') throw new AppError('invalid_state');
    const now = Date.now();
    db.prepare(`UPDATE request_items SET status = 'approved', reject_reason = NULL, reviewed_at = ?, reviewed_by = ? WHERE id = ? AND workspace_id = ?`).run(
      now,
      actor.userId ?? null,
      itemId,
      workspaceId,
    );
    logAudit(db, { workspaceId, actor, action: 'document.approved', entityType: 'document', entityId: itemId, detail: `${item.name} (${request.title})`, now });
    return request.id;
  })();
}

/** Uploaded/Approved → Rejected with a mandatory reason that the recipient sees in their portal. */
export function rejectItem(db: Db, workspace: WorkspaceRow, actor: Actor, itemId: string, reasonRaw: unknown): string {
  const reason = requireText(reasonRaw, 500, 'reason_required');
  return db.transaction(() => {
    const { item, request } = loadTarget(db, workspace.id, itemId);
    if (item.status !== 'uploaded' && item.status !== 'approved') throw new AppError('invalid_state');
    const now = Date.now();
    db.prepare(`UPDATE request_items SET status = 'rejected', reject_reason = ?, reviewed_at = ?, reviewed_by = ? WHERE id = ? AND workspace_id = ?`).run(
      reason,
      now,
      actor.userId ?? null,
      itemId,
      workspace.id,
    );
    logAudit(db, { workspaceId: workspace.id, actor, action: 'document.rejected', entityType: 'document', entityId: itemId, detail: `${item.name} (${request.title}) — ${reason}`, now });
    if (request.status === 'active') {
      const recipient = db.prepare('SELECT * FROM recipients WHERE id = ?').get(request.recipient_id) as RecipientRow;
      queueEmail(db, {
        workspaceId: workspace.id,
        to: recipient.email,
        template: 'document_rejected',
        locale: recipient.locale,
        vars: { workspaceName: workspace.name, contactName: recipient.contact_name, documentName: item.name, reason, link: portalLink(db, request) },
      });
    }
    return request.id;
  })();
}
