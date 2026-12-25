import type { Metadata } from 'next';
import Link from 'next/link';
import type { ReactNode } from 'react';
import { logoutAction } from '@/app/actions';
import { LangToggle } from '@/components/LangToggle';
import { LegalLinks, Logo } from '@/components/SiteChrome';
import { requireAuth } from '@/lib/auth/current';
import { getI18n } from '@/lib/i18n/server';
import { effectivePlan } from '@/lib/plans';

export const metadata: Metadata = { title: 'Dashboard', robots: { index: false, follow: false } };

export default async function DashboardLayout({ children }: { children: ReactNode }) {
  const { user, workspace } = await requireAuth();
  const { d, locale } = await getI18n();
  const n = d.nav;
  const links: [string, string][] = [
    ['/dashboard', n.overview],
    ['/dashboard/requests', n.requests],
    ['/dashboard/recipients', n.recipients],
    ['/dashboard/templates', n.templates],
    ['/dashboard/expiry', n.expiry],
    ['/dashboard/audit', n.audit],
    ['/dashboard/billing', n.billing],
    ['/dashboard/settings', n.settings],
  ];
  return (
    <div className="app">
      <aside className="side">
        <Logo href="/dashboard" />
        <div className="ws">
          <strong data-testid="workspace-name">{workspace.name}</strong>
          <div style={{ marginTop: 6 }}>
            <span className="badge badge-plan" data-testid="plan-badge">
              {d.pricing[effectivePlan(workspace)].name}
            </span>
          </div>
        </div>
        <nav aria-label="Dashboard">
          {links.map(([href, label]) => (
            <Link key={href} href={href}>
              {label}
            </Link>
          ))}
        </nav>
        <div className="bottom">
          <LangToggle locale={locale} label={d.common.language} />
          <span className="small muted" style={{ overflowWrap: 'anywhere' }}>
            {user.email}
          </span>
          <form action={logoutAction}>
            <button className="btn btn-ghost btn-sm">{n.logout}</button>
          </form>
        </div>
      </aside>
      <div className="main">
        <main id="main">{children}</main>
        <footer className="small muted row" style={{ marginTop: 40 }}>
          <LegalLinks d={d} />
        </footer>
      </div>
    </div>
  );
}
