import { AppError, type ErrorCode } from './errors';
import { DEFAULT_LOCALE, isLocale } from './i18n/config';
import type { Locale } from './types';

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;

export function normalizeEmail(raw: unknown): string {
  const v = typeof raw === 'string' ? raw.trim().toLowerCase() : '';
  if (v.length > 254 || !EMAIL_RE.test(v)) throw new AppError('email_invalid');
  return v;
}

/** Trimmed, non-empty, length-capped single-line text. */
export function requireText(raw: unknown, max: number, code: ErrorCode = 'name_required'): string {
  const v = typeof raw === 'string' ? raw.replace(/\s+/g, ' ').trim() : '';
  if (!v) throw new AppError(code);
  if (v.length > max) throw new AppError('invalid_input');
  return v;
}

export function optionalText(raw: unknown, max: number): string {
  const v = typeof raw === 'string' ? raw.replace(/\s+/g, ' ').trim() : '';
  if (v.length > max) throw new AppError('invalid_input');
  return v;
}

export function toLocale(raw: unknown): Locale {
  return isLocale(raw) ? raw : DEFAULT_LOCALE;
}

/** Reads a FormData field as a string ('' for files/missing). */
export function field(form: FormData, name: string): string {
  const v = form.get(name);
  return typeof v === 'string' ? v : '';
}
