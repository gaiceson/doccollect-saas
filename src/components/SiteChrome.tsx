import Link from 'next/link';
import type { Dict } from '@/lib/i18n';
import { BUSINESS } from '@/lib/i18n/legal';
import type { Locale } from '@/lib/types';
import { LangSelect } from './LangSelect';

export function Logo({ href = '/' }: { href?: string }) {
  return (
    <Link href={href} className="logo">
      <span className="logo-mark" aria-hidden="true" />
      DocCollect
    </Link>
  );
}

export function SiteHeader({ d, loggedIn }: { d: Dict; loggedIn: boolean }) {
  return (
    <header className="site-header">
      <a href="#main" className="skip">
        {d.common.skipToContent}
      </a>
      <div className="wrap">
        <Logo />
        <nav className="nav" aria-label={d.common.mainNav}>
          <Link href="/#features" className="nav-anchor">
            {d.nav.features}
          </Link>
          <Link href="/#pricing" className="nav-anchor">
            {d.nav.pricing}
          </Link>
          {loggedIn ? (
            <Link href="/dashboard" className="btn btn-sm">
              {d.nav.dashboard}
            </Link>
          ) : (
            <>
              <Link href="/login">{d.nav.login}</Link>
              <Link href="/signup" className="btn btn-sm">
                {d.nav.signup}
              </Link>
            </>
          )}
        </nav>
        <LangSelect />
      </div>
    </header>
  );
}

export function LegalLinks({ d }: { d: Dict }) {
  return (
    <>
      <Link href="/terms">{d.footer.terms}</Link>
      <Link href="/privacy">{d.footer.privacy}</Link>
      <Link href="/refund">{d.footer.refund}</Link>
    </>
  );
}

export function BusinessInfo({ d, locale }: { d: Dict; locale: Locale }) {
  return (
    <dl>
      <div>
        <dt>{d.footer.company}</dt>
        <dd>{BUSINESS.name}</dd>
      </div>
      <div>
        <dt>{d.footer.representative}</dt>
        <dd>{BUSINESS.representative}</dd>
      </div>
      <div>
        <dt>{d.footer.regNo}</dt>
        <dd>{BUSINESS.regNo}</dd>
      </div>
      <div>
        <dt>{d.footer.address}</dt>
        <dd>
          {BUSINESS.address}
          {locale !== 'ko' ? ` · ${BUSINESS.addressEn}` : ''}
        </dd>
      </div>
      <div>
        <dt>{d.footer.contact}</dt>
        <dd>
          <a href={`mailto:${BUSINESS.email}`}>{BUSINESS.email}</a>
        </dd>
      </div>
    </dl>
  );
}

export function SiteFooter({ d, locale }: { d: Dict; locale: Locale }) {
  return (
    <footer className="site-footer">
      <div className="wrap">
        <nav className="links" aria-label={d.footer.legal}>
          <LegalLinks d={d} />
        </nav>
        <BusinessInfo d={d} locale={locale} />
        <p className="small" style={{ marginTop: 12 }}>
          © {new Date().getUTCFullYear()} {BUSINESS.name}. {d.footer.rights}
        </p>
      </div>
    </footer>
  );
}
