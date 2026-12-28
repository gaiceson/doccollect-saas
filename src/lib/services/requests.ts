import type { Db } from '../db';
import { AppError } from '../errors';
import { getAppUrl } from '../env';
import { newId } from '../ids';
import { logAudit } from '../audit';
import { limitsFor } from '../plans';
import { hit } from '../rate-limit';
import { getSecret, parseRequestToken, signRequestToken, verifyRequestToken } from '../tokens';
import { optionalText } from '../validate';
import { queueEmail } from '../email/send';
import { createRecipient, getRecipient } from './recipients';
import { getTemplate, listTemplates } from './templates';
import type { Actor, FileRow, Locale, RecipientRow, RequestItemRow, RequestRow, WorkspaceRow } from '../types';

/** Path of the recipient portal for a request, e.g. `/r/<id>.<signature>`. */
export function portalPath(db: Db, request: Pick<RequestRow, 'id' | 'token_version'>): string {
  return `/r/${signRequestToken(getSecret(db), request.id, request.token_version)}`;
}

export function portalLink(db: Db, request: Pick<RequestRow, 'id' | 'token_version'>): string {
  return `${getAppUrl()}${portalPath(db, request)}`;
}

export function countActiveRequests(db: Db, workspaceId: string): number {
  return (db.prepare(`SELECT COUNT(*) AS n FROM requests WHERE workspace_id = ? AND status = 'active'`).get(workspaceId) as { n: number }).n;
}

function sendInvite(db: Db, workspace: WorkspaceRow, actor: Actor, request: RequestRow, recipient: RecipientRow, itemCount: number): void {
  queueEmail(db, {
    workspaceId: workspace.id,
    to: recipient.email,
    template: 'request_invite',
    locale: recipient.locale,
    vars: { workspaceName: workspace.name, contactName: recipient.contact_name, title: request.title, itemCount, link: portalLink(db, request) },
  });
  logAudit(db, { workspaceId: workspace.id, actor, action: 'request.invite_sent', entityType: 'request', entityId: request.id, detail: recipient.email });
}

/** Assigns a template's document set to a recipient and emails them their magic link. */
export function createRequest(db: Db, workspace: WorkspaceRow, actor: Actor, input: { recipientId: unknown; templateId: unknown; title?: unknown }): string {
  const recipientId = typeof input.recipientId === 'string' ? input.recipientId : '';
  const templateId = typeof input.templateId === 'string' ? input.templateId : '';
  const customTitle = optionalText(input.title, 160);
  return db
    .transaction(() => {
      const recipient = getRecipient(db, workspace.id, recipientId);
      const template = getTemplate(db, workspace.id, templateId);
      if (!recipient || !template) throw new AppError('not_found');
      if (template.items.length === 0) throw new AppError('template_empty');
      if (countActiveRequests(db, workspace.id) >= limitsFor(workspace).activeRequests) throw new AppError('limit_requests');

      const now = Date.now();
      const request: RequestRow = {
        id: newId(),
        workspace_id: workspace.id,
        recipient_id: recipient.id,
        template_id: template.id,
        title: customTitle || template.name,
        status: 'active',
        token_version: 1,
        created_at: now,
        archived_at: null,
      };
      db.prepare('INSERT INTO requests (id, workspace_id, recipient_id, template_id, title, status, token_version, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)').run(
        request.id,
        request.workspace_id,
        request.recipient_id,
        request.template_id,
        request.title,
        request.status,
        request.token_version,
        now,
      );
      const stmt = db.prepare('INSERT INTO request_items (id, request_id, workspace_id, name, required, requires_expiry, sort) VALUES (?, ?, ?, ?, ?, ?, ?)');
      template.items.forEach((it, i) => stmt.run(newId(), request.id, workspace.id, it.name, it.required, it.requires_expiry, i));
      logAudit(db, { workspaceId: workspace.id, actor, action: 'request.created', entityType: 'request', entityId: request.id, detail: `${request.title} → ${recipient.company_name}`, now });
      sendInvite(db, workspace, actor, request, recipient, template.items.length);
      return request.id;
    })
    .immediate();
}

/**
 * Onboarding shortcut: one example recipient plus one request from the first usable template, created atomically.
 * The caller passes the signed-in user's own email, so the invitation never reaches a third party.
 */
export function createSampleRequest(db: Db, workspace: WorkspaceRow, actor: Actor, input: { companyName: string; contactName: string; email: string; locale: Locale }): string {
  return db
    .transaction(() => {
      const template = listTemplates(db, workspace.id).find((t) => t.items.length > 0);
      if (!template) throw new AppError('template_empty');
      const recipientId = createRecipient(db, workspace, actor, input);
      return createRequest(db, workspace, actor, { recipientId, templateId: template.id });
    })
    .immediate();
}

export interface RequestListRow extends RequestRow {
  company_name: string;
  contact_name: string;
  total: number;
  approved: number;
  uploaded: number;
  rejected: number;
}

export function listRequests(db: Db, workspaceId: string): RequestListRow[] {
  return db
    .prepare(
      `SELECT q.*, r.company_name, r.contact_name,
              COUNT(i.id) AS total,
              COALESCE(SUM(i.status = 'approved'), 0) AS approved,
              COALESCE(SUM(i.status = 'uploaded'), 0) AS uploaded,
              COALESCE(SUM(i.status = 'rejected'), 0) AS rejected
       FROM requests q
       JOIN recipients r ON r.id = q.recipient_id
       LEFT JOIN request_items i ON i.request_id = q.id
       WHERE q.workspace_id = ?
       GROUP BY q.id
       ORDER BY (q.status = 'active') DESC, q.created_at DESC`,
    )
    .all(workspaceId) as RequestListRow[];
}

export type ItemWithFile = RequestItemRow & { file: FileRow | null };

export interface RequestDetail {
  request: RequestRow;
  recipient: RecipientRow;
  items: ItemWithFile[];
}

function loadItems(db: Db, requestId: string): ItemWithFile[] {
  const items = db.prepare('SELECT * FROM request_items WHERE request_id = ? ORDER BY sort, name').all(requestId) as RequestItemRow[];
  const fileStmt = db.prepare('SELECT * FROM files WHERE id = ?');
  return items.map((i) => ({ ...i, file: i.current_file_id ? ((fileStmt.get(i.current_file_id) as FileRow | undefined) ?? null) : null }));
}

export function getRequestDetail(db: Db, workspaceId: string, requestId: string): RequestDetail | null {
  const request = db.prepare('SELECT * FROM requests WHERE id = ? AND workspace_id = ?').get(requestId, workspaceId) as RequestRow | undefined;
  if (!request) return null;
  const recipient = db.prepare('SELECT * FROM recipients WHERE id = ?').get(request.recipient_id) as RecipientRow;
  return { request, recipient, items: loadItems(db, request.id) };
}

function mustGetRequest(db: Db, workspaceId: string, requestId: string): RequestDetail {
  const detail = getRequestDetail(db, workspaceId, requestId);
  if (!detail) throw new AppError('not_found');
  return detail;
}

/** Archiving frees an "active request" slot and disables the magic link. */
export function archiveRequest(db: Db, workspaceId: string, actor: Actor, requestId: string): void {
  db.transaction(() => {
    const { request } = mustGetRequest(db, workspaceId, requestId);
    if (request.status !== 'active') throw new AppError('invalid_state');
    db.prepare(`UPDATE requests SET status = 'archived', archived_at = ? WHERE id = ? AND workspace_id = ?`).run(Date.now(), requestId, workspaceId);
    logAudit(db, { workspaceId, actor, action: 'request.archived', entityType: 'request', entityId: requestId, detail: request.title });
  })();
}

/** Revokes the current magic link by bumping the token version. Returns the new link. */
export function regenerateLink(db: Db, workspaceId: string, actor: Actor, requestId: string): string {
  return db.transaction(() => {
    const { request } = mustGetRequest(db, workspaceId, requestId);
    if (request.status !== 'active') throw new AppError('invalid_state');
    const version = request.token_version + 1;
    db.prepare('UPDATE requests SET token_version = ? WHERE id = ? AND workspace_id = ?').run(version, requestId, workspaceId);
    logAudit(db, { workspaceId, actor, action: 'request.link_regenerated', entityType: 'request', entityId: requestId, detail: request.title });
    return portalLink(db, { id: requestId, token_version: version });
  })();
}

export function resendInvite(db: Db, workspace: WorkspaceRow, actor: Actor, requestId: string): void {
  db.transaction(() => {
    const { request, recipient, items } = mustGetRequest(db, workspace.id, requestId);
    if (request.status !== 'active') throw new AppError('invalid_state');
    if (!hit(db, 'inviteResend', request.id).ok) throw new AppError('rate_limited');
    sendInvite(db, workspace, actor, request, recipient, items.length);
  })();
}

export interface PortalContext {
  request: RequestRow;
  recipient: RecipientRow;
  workspace: WorkspaceRow;
  items: ItemWithFile[];
}

/**
 * Resolves a magic-link token to its request. Returns null for malformed,
 * forged, revoked (old token version) or archived links — callers must not
 * reveal which.
 */
export function resolvePortal(db: Db, token: string): PortalContext | null {
  const parsed = parseRequestToken(token);
  if (!parsed) return null;
  const request = db.prepare('SELECT * FROM requests WHERE id = ?').get(parsed.requestId) as RequestRow | undefined;
  // Verify against a dummy version when the request is unknown so timing does not reveal existence.
  const valid = verifyRequestToken(getSecret(db), token, request?.token_version ?? 0);
  if (!request || !valid || request.status !== 'active') return null;
  const recipient = db.prepare('SELECT * FROM recipients WHERE id = ?').get(request.recipient_id) as RecipientRow;
  const workspace = db.prepare('SELECT * FROM workspaces WHERE id = ?').get(request.workspace_id) as WorkspaceRow;
  return { request, recipient, workspace, items: loadItems(db, request.id) };
}
