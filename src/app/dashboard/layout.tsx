import type { Metadata } from 'next';
import Link from 'next/link';
import type { ReactNode } from 'react';
import { logoutAction } from '@/app/actions';
import { ContactButton } from '@/components/ContactButton';
import { HelpButton } from '@/components/HelpButton';
import { LangSelect } from '@/components/LangSelect';
import { LegalLinks, Logo } from '@/components/SiteChrome';
import { requireAuth } from '@/lib/auth/current';
import { getI18n } from '@/lib/i18n/server';
import { effectivePlan } from '@/lib/plans';

export async function generateMetadata(): Promise<Metadata> {
  return { title: (await getI18n()).d.nav.dashboard, robots: { index: false, follow: false } };
}

export default async function DashboardLayout({ children }: { children: ReactNode }) {
  const { user, workspace } = await requireAuth();
  const { d } = await getI18n();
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
        <nav aria-label={n.dashboard}>
          {links.map(([href, label]) => (
            <Link key={href} href={href}>
              {label}
            </Link>
          ))}
        </nav>
        <nav className="side-support" aria-label={n.support} data-testid="side-support">
          <Link href="/dashboard/guide" data-testid="nav-guide">
            {n.guide}
          </Link>
          <ContactButton className="side-link" />
        </nav>
        <div className="bottom">
          <span className="small muted" style={{ overflowWrap: 'anywhere' }}>
            {user.email}
          </span>
          <form action={logoutAction}>
            <button className="btn btn-ghost btn-sm">{n.logout}</button>
          </form>
          <p className="side-legal" data-testid="side-legal">
            <LegalLinks d={d} />
          </p>
        </div>
      </aside>
      <div className="main">
        <div className="topbar">
          <HelpButton />
          <LangSelect />
        </div>
        <main id="main">{children}</main>
        <footer className="small muted row main-legal" style={{ marginTop: 40 }}>
          <LegalLinks d={d} />
        </footer>
      </div>
    </div>
  );
}
