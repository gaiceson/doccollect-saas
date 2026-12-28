import type { Metadata } from 'next';
import type { ReactNode } from 'react';
import { I18nProvider } from '@/components/I18nProvider';
import { getI18n } from '@/lib/i18n/server';
import './globals.css';

export async function generateMetadata(): Promise<Metadata> {
  const { d } = await getI18n();
  return { title: { default: d.meta.title, template: '%s · DocCollect' }, description: d.meta.description };
}

export default async function RootLayout({ children }: { children: ReactNode }) {
  const { locale, d } = await getI18n();
  return (
    <html lang={locale}>
      <body>
        <I18nProvider locale={locale} dict={d}>
          {children}
        </I18nProvider>
      </body>
    </html>
  );
}
