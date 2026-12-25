'use client';

import { usePathname } from 'next/navigation';
import type { Locale } from '@/lib/types';

/** EN/KO switch. Plain links to /api/lang so it works without JavaScript too. */
export function LangToggle({ locale, label }: { locale: Locale; label: string }) {
  const pathname = usePathname() || '/';
  const href = (l: Locale) => `/api/lang?l=${l}&next=${encodeURIComponent(pathname)}`;
  return (
    <nav className="lang" aria-label={label}>
      <a href={href('en')} hrefLang="en" aria-current={locale === 'en' ? 'true' : undefined} rel="nofollow">
        EN
      </a>
      <a href={href('ko')} hrefLang="ko" aria-current={locale === 'ko' ? 'true' : undefined} rel="nofollow">
        KO
      </a>
    </nav>
  );
}
