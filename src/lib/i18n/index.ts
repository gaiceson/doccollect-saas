import type { Locale } from '../types';
import { en, type Dict } from './en';
import { ko } from './ko';

export const LOCALES: readonly Locale[] = ['en', 'ko'];
export const DEFAULT_LOCALE: Locale = 'en';
export const LOCALE_COOKIE = 'dc_lang';

export function isLocale(v: unknown): v is Locale {
  return v === 'en' || v === 'ko';
}

const DICTS: Record<Locale, Dict> = { en, ko };

export function getDict(locale: Locale): Dict {
  return DICTS[locale];
}

export type { Dict };

/** Only same-site absolute paths are valid redirect targets (blocks `//evil.com`, `/\evil.com`, schemes). */
export function safeNextPath(raw: string | null | undefined, fallback = '/'): string {
  if (!raw || !raw.startsWith('/') || raw.startsWith('//') || raw.includes('\\') || /[\u0000-\u001f]/.test(raw)) return fallback;
  return raw;
}

export function formatDateTime(ms: number): string {
  return new Date(ms).toISOString().slice(0, 16).replace('T', ' ');
}

export function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / 1024 / 1024).toFixed(1)} MB`;
}
