'use client';

import { usePathname } from 'next/navigation';
import { isLocale, LOCALE_NAMES, LOCALES } from '@/lib/i18n/config';
import { useI18n } from './I18nProvider';

/**
 * Language menu (English / 한국어 / 日本語 / Español). Picking a language switches the page at once.
 * Without JavaScript it degrades to a GET form on /api/lang.
 */
export function LangSelect() {
  const { locale, d, setLocale } = useI18n();
  const pathname = usePathname() || '/';
  return (
    <form className="lang" action="/api/lang" method="get">
      <input type="hidden" name="next" value={pathname} />
      <select
        name="l"
        aria-label={d.common.language}
        data-testid="lang-select"
        value={locale}
        onChange={(e) => {
          if (isLocale(e.target.value)) setLocale(e.target.value);
        }}
      >
        {LOCALES.map((l) => (
          <option key={l} value={l} lang={l}>
            {LOCALE_NAMES[l]}
          </option>
        ))}
      </select>
      <noscript>
        <button className="btn btn-ghost btn-sm">OK</button>
      </noscript>
    </form>
  );
}
