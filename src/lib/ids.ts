import { randomBytes } from 'node:crypto';

/** 128-bit URL-safe random identifier (22 chars, alphabet [A-Za-z0-9_-]). */
export function newId(): string {
  return randomBytes(16).toString('base64url');
}
