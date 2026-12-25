import type { Metadata } from 'next';
import type { ReactNode } from 'react';
import { getLocale } from '@/lib/i18n/server';
import './globals.css';

export const metadata: Metadata = {
  title: { default: 'DocCollect — Document collection & expiry tracking', template: '%s · DocCollect' },
  description: 'Collect documents from vendors, hires and tenants through one secure link, review them in one click and track every expiry date.',
};

export default async function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang={await getLocale()}>
      <body>{children}</body>
    </html>
  );
}
