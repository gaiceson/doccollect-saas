import type { Db } from '../db';
import { AppError } from '../errors';
import { newId } from '../ids';
import { logAudit } from '../audit';
import { limitsFor } from '../plans';
import { requireText } from '../validate';
import { detectFileType } from '../files/magic';
import { deleteFile, readFile, saveFile, storageKey } from '../files/storage';
import type { Actor, WorkspaceRow } from '../types';

export const MAX_LOGO_BYTES = 1024 * 1024;
const COLOR_RE = /^#[0-9a-f]{6}$/i;

export function renameWorkspace(db: Db, workspaceId: string, nameRaw: unknown): void {
  db.prepare('UPDATE workspaces SET name = ? WHERE id = ?').run(requireText(nameRaw, 100), workspaceId);
}

/** White-label settings (Business plan): portal accent colour and logo. */
export function updateBranding(
  db: Db,
  workspace: WorkspaceRow,
  actor: Actor,
  input: { color: string; logo?: Uint8Array | null; removeLogo?: boolean },
): void {
  if (!limitsFor(workspace).whiteLabel) throw new AppError('plan_required');
  const color = input.color.trim();
  if (color && !COLOR_RE.test(color)) throw new AppError('color_invalid');

  let logoKey = workspace.brand_logo_key;
  let logoMime = workspace.brand_logo_mime;
  let stale: string | null = null;
  if (input.logo && input.logo.byteLength > 0) {
    const mime = detectFileType(input.logo);
    if ((mime !== 'image/png' && mime !== 'image/jpeg') || input.logo.byteLength > MAX_LOGO_BYTES) throw new AppError('logo_invalid');
    stale = logoKey;
    logoKey = storageKey(workspace.id, newId());
    logoMime = mime;
    saveFile(logoKey, input.logo);
  } else if (input.removeLogo) {
    stale = logoKey;
    logoKey = null;
    logoMime = null;
  }

  db.transaction(() => {
    db.prepare('UPDATE workspaces SET brand_color = ?, brand_logo_key = ?, brand_logo_mime = ? WHERE id = ?').run(color ? color.toLowerCase() : null, logoKey, logoMime, workspace.id);
    logAudit(db, { workspaceId: workspace.id, actor, action: 'workspace.branding_updated', entityType: 'workspace', entityId: workspace.id });
  })();
  if (stale) deleteFile(stale);
}

export interface Branding {
  color: string | null;
  hasLogo: boolean;
}

/** Branding only applies while the workspace is entitled to white-labelling. */
export function getBranding(workspace: WorkspaceRow, now: number = Date.now()): Branding {
  if (!limitsFor(workspace, now).whiteLabel) return { color: null, hasLogo: false };
  return { color: workspace.brand_color, hasLogo: Boolean(workspace.brand_logo_key) };
}

export function readLogo(workspace: WorkspaceRow): { bytes: Buffer; mime: string } | null {
  if (!getBranding(workspace).hasLogo || !workspace.brand_logo_key || !workspace.brand_logo_mime) return null;
  const bytes = readFile(workspace.brand_logo_key);
  return bytes ? { bytes, mime: workspace.brand_logo_mime } : null;
}
