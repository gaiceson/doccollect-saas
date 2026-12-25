import fs from 'node:fs';
import path from 'node:path';

/** Root of the local-disk storage driver (STORAGE_DRIVER=local). */
export function uploadRoot(env: Record<string, string | undefined> = process.env): string {
  return path.resolve(/*turbopackIgnore: true*/ env.UPLOAD_DIR?.trim() || './.data/uploads');
}

const KEY_RE = /^[A-Za-z0-9_-]{22}\/[A-Za-z0-9_-]{22}$/;

/** Storage keys are always `<workspaceId>/<fileId>`; anything else is rejected (no traversal). */
function resolveKey(key: string): string {
  if (!KEY_RE.test(key)) throw new Error('Invalid storage key');
  return path.join(/*turbopackIgnore: true*/ uploadRoot(), key);
}

export function storageKey(workspaceId: string, fileId: string): string {
  return `${workspaceId}/${fileId}`;
}

export function saveFile(key: string, bytes: Uint8Array): void {
  const full = resolveKey(key);
  fs.mkdirSync(/*turbopackIgnore: true*/ path.dirname(full), { recursive: true });
  fs.writeFileSync(/*turbopackIgnore: true*/ full, bytes, { flag: 'wx', mode: 0o600 });
}

export function readFile(key: string): Buffer | null {
  try {
    return fs.readFileSync(/*turbopackIgnore: true*/ resolveKey(key));
  } catch {
    return null;
  }
}

export function deleteFile(key: string): void {
  try {
    fs.rmSync(/*turbopackIgnore: true*/ resolveKey(key), { force: true });
  } catch {
    /* best effort */
  }
}
