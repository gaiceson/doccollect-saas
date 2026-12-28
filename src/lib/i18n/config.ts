import type { Locale } from '../types';

// Kept free of dictionary imports so client components can use it without bundling every language.

export const LOCALES: readonly Locale[] = ['en', 'ko', 'ja', 'es'];
export const DEFAULT_LOCALE: Locale = 'en';
/** Cookie and localStorage key holding the visitor's language. */
export const LOCALE_COOKIE = 'lang';
/** Cookie written by the former EN/KO toggle; still honoured so nobody's choice is lost. */
export const LEGACY_LOCALE_COOKIE = 'dc_lang';
/** Each language named in itself, for the language menu. */
export const LOCALE_NAMES: Record<Locale, string> = { en: 'English', ko: '한국어', ja: '日本語', es: 'Español' };

export function isLocale(v: unknown): v is Locale {
  return typeof v === 'string' && (LOCALES as readonly string[]).includes(v);
}
