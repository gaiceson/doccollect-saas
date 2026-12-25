import type { ReactNode } from 'react';
import { SiteFooter, SiteHeader } from '@/components/SiteChrome';
import { getAuth } from '@/lib/auth/current';
import { getI18n } from '@/lib/i18n/server';

export default async function SiteLayout({ children }: { children: ReactNode }) {
  const { d, locale } = await getI18n();
  const auth = await getAuth();
  return (
    <>
      <SiteHeader d={d} locale={locale} loggedIn={Boolean(auth)} />
      <main id="main">{children}</main>
      <SiteFooter d={d} locale={locale} />
    </>
  );
}
