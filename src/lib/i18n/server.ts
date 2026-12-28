import 'server-only';
import { cookies } from 'next/headers';
import type { Locale } from '../types';
import { DEFAULT_LOCALE, getDict, isLocale, LEGACY_LOCALE_COOKIE, LOCALE_COOKIE, type Dict } from './index';

/** English unless the visitor picked another language in the language menu (`lang` cookie). */
export async function getLocale(): Promise<Locale> {
  const jar = await cookies();
  const v = jar.get(LOCALE_COOKIE)?.value ?? jar.get(LEGACY_LOCALE_COOKIE)?.value;
  return isLocale(v) ? v : DEFAULT_LOCALE;
}

export async function getI18n(): Promise<{ locale: Locale; d: Dict }> {
  const locale = await getLocale();
  return { locale, d: getDict(locale) };
}
