import type { Db } from '../db';
import { AppError } from '../errors';
import { getAppUrl } from '../env';
import { newId } from '../ids';
import { logAudit } from '../audit';
import { ABSOLUTE_MAX_FILE_BYTES, limitsFor } from '../plans';
import { sha256Hex } from '../tokens';
import { canUpload, isValidDate, todayIso } from '../status';
import { detectFileType, sanitizeFilename } from '../files/magic';
import { deleteFile, readFile, saveFile, storageKey } from '../files/storage';
import { queueEmail } from '../email/send';
import { listOwners } from './auth';
import { resolvePortal } from './requests';
import type { FileRow } from '../types';

export interface UploadInput {
  token: string;
  itemId: string;
  filename: string;
  bytes: Uint8Array;
  /** `YYYY-MM-DD` or empty. */
  expiresOn: string;
  ip?: string | null;
  now?: number;
}

/**
 * A recipient submits (or replaces) a document through their magic link.
 * Validation order matters: capability → item state → size → magic bytes → expiry.
 */
export function submitUpload(db: Db, input: UploadInput): FileRow {
  const now = input.now ?? Date.now();
  const today = todayIso(now);
  const portal = resolvePortal(db, input.token);
  if (!portal) throw new AppError('link_invalid');
  const { request, recipient, workspace } = portal;

  const item = portal.items.find((i) => i.id === input.itemId);
  if (!item) throw new AppError('not_found');
  if (!canUpload(item, today)) throw new AppError('item_locked');

  const size = input.bytes.byteLength;
  if (size === 0) throw new AppError('file_missing');
  if (size > Math.min(limitsFor(workspace, now).maxFileBytes, ABSOLUTE_MAX_FILE_BYTES)) throw new AppError('file_too_large');

  const mime = detectFileType(input.bytes);
  if (!mime) throw new AppError('file_type_invalid');

  const expiresOn = input.expiresOn.trim();
  if (!expiresOn) {
    if (item.requires_expiry) throw new AppError('expiry_required');
  } else {
    if (!isValidDate(expiresOn)) throw new AppError('expiry_invalid');
    if (expiresOn < today) throw new AppError('expiry_past');
  }

  const file: FileRow = {
    id: newId(),
    workspace_id: workspace.id,
    request_item_id: item.id,
    original_name: sanitizeFilename(input.filename, mime),
    mime,
    size,
    storage_key: '',
    sha256: sha256Hex(Buffer.from(input.bytes)),
    created_at: now,
  };
  file.storage_key = storageKey(workspace.id, file.id);

  // A file that is replaced before anyone reviewed it has no audit value. Dropping it bounds how much
  // disk a link holder can consume: at most one unreviewed file per document.
  const superseded = item.status === 'uploaded' ? item.file : null;

  saveFile(file.storage_key, input.bytes);
  try {
    db.transaction(() => {
      db.prepare('INSERT INTO files (id, workspace_id, request_item_id, original_name, mime, size, storage_key, sha256, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)').run(
        file.id,
        file.workspace_id,
        file.request_item_id,
        file.original_name,
        file.mime,
        file.size,
        file.storage_key,
        file.sha256,
        file.created_at,
      );
      // Guard on the state we validated: a concurrent approval must not be silently overwritten.
      const res = db
        .prepare(
          `UPDATE request_items
           SET status = 'uploaded', current_file_id = ?, expires_on = ?, reject_reason = NULL, uploaded_at = ?, reviewed_at = NULL, reviewed_by = NULL
           WHERE id = ? AND request_id = ? AND status = ? AND expires_on IS ? AND current_file_id IS ?`,
        )
        .run(file.id, expiresOn || null, now, item.id, request.id, item.status, item.expires_on, item.current_file_id);
      if (res.changes !== 1) throw new AppError('item_locked');
      if (superseded) db.prepare('DELETE FROM files WHERE id = ? AND workspace_id = ?').run(superseded.id, workspace.id);
      logAudit(db, {
        workspaceId: workspace.id,
        actor: { type: 'recipient', label: `${recipient.company_name} <${recipient.email}>`, ip: input.ip },
        action: 'document.uploaded',
        entityType: 'document',
        entityId: item.id,
        detail: `${item.name} — ${file.original_name} (${size} bytes)${expiresOn ? `, expires ${expiresOn}` : ''}`,
        now,
      });
      for (const owner of listOwners(db, workspace.id)) {
        queueEmail(db, {
          workspaceId: workspace.id,
          to: owner.email,
          template: 'document_uploaded',
          locale: owner.locale,
          vars: { recipientCompany: recipient.company_name, documentName: item.name, requestTitle: request.title, link: `${getAppUrl()}/dashboard/requests/${request.id}` },
        });
      }
    })();
  } catch (e) {
    deleteFile(file.storage_key);
    throw e;
  }
  if (superseded) deleteFile(superseded.storage_key);
  return file;
}

/** Loads a stored document for a workspace member. Cross-tenant ids resolve to null. */
export function getFileForWorkspace(db: Db, workspaceId: string, fileId: string): { file: FileRow; bytes: Buffer } | null {
  const file = db.prepare('SELECT * FROM files WHERE id = ? AND workspace_id = ?').get(fileId, workspaceId) as FileRow | undefined;
  if (!file) return null;
  const bytes = readFile(file.storage_key);
  return bytes ? { file, bytes } : null;
}
