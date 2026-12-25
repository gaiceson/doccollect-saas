export type AllowedMime = 'application/pdf' | 'image/jpeg' | 'image/png';

const PNG = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];

function startsWith(buf: Uint8Array, sig: number[]): boolean {
  return buf.length >= sig.length && sig.every((b, i) => buf[i] === b);
}

/**
 * Identifies a file by its leading magic bytes. The client-supplied MIME type
 * and extension are never trusted. Returns null for anything but PDF/JPEG/PNG.
 */
export function detectFileType(buf: Uint8Array): AllowedMime | null {
  if (startsWith(buf, [0x25, 0x50, 0x44, 0x46, 0x2d])) return 'application/pdf'; // %PDF-
  if (startsWith(buf, [0xff, 0xd8, 0xff])) return 'image/jpeg';
  if (startsWith(buf, PNG)) return 'image/png';
  return null;
}

export const EXTENSION: Record<AllowedMime, string> = {
  'application/pdf': 'pdf',
  'image/jpeg': 'jpg',
  'image/png': 'png',
};

/** Strips paths and control characters from a client-supplied filename. */
export function sanitizeFilename(name: string, mime: AllowedMime): string {
  const base = name.split(/[\\/]/).pop() ?? '';
  const clean = base.replace(/[\u0000-\u001f\u007f<>:"|?*]/g, '').trim().slice(0, 120);
  return clean || `document.${EXTENSION[mime]}`;
}
