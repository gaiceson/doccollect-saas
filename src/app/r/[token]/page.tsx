import type { Metadata } from 'next';
import type { CSSProperties } from 'react';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { Flash, type SearchParams } from '@/components/Flash';
import { LangSelect } from '@/components/LangSelect';
import { LegalLinks } from '@/components/SiteChrome';
import { StatusBadge } from '@/components/StatusBadge';
import { getDb } from '@/lib/db';
import { getI18n } from '@/lib/i18n/server';
import { limitsFor } from '@/lib/plans';
import { canUpload, displayStatus, todayIso } from '@/lib/status';
import { getBranding } from '@/lib/services/branding';
import { resolvePortal } from '@/lib/services/requests';

export async function generateMetadata(): Promise<Metadata> {
  return { title: (await getI18n()).d.portal.title, robots: { index: false, follow: false }, referrer: 'no-referrer' };
}

/** Login-free recipient portal. The token in the URL is the only credential. */
export default async function PortalPage({ params, searchParams }: { params: Promise<{ token: string }>; searchParams: Promise<SearchParams> }) {
  const { token } = await params;
  const portal = resolvePortal(getDb(), token);
  if (!portal) notFound();
  const { d } = await getI18n();
  const t = d.portal;
  const { request, recipient, workspace, items } = portal;
  const today = todayIso();
  const branding = getBranding(workspace);
  const maxMb = Math.round(limitsFor(workspace).maxFileBytes / 1024 / 1024);
  const approved = items.filter((i) => i.status === 'approved').length;
  const accent = branding.color ? ({ '--portal-accent': branding.color } as CSSProperties) : undefined;

  return (
    <div className="portal" style={accent}>
      <header className="portal-head">
        <div className="narrow">
          {/* eslint-disable-next-line @next/next/no-img-element -- tenant logo served from a token-authorised route */}
          {branding.hasLogo && <img src={`/api/r/${token}/logo`} alt="" />}
          <span className="portal-org" data-testid="portal-org">
            {workspace.name}
          </span>
          <span className="grow" />
          <LangSelect />
        </div>
      </header>

      <main id="main" className="narrow stack" style={{ padding: '28px 0 48px' }}>
        <div>
          <h1>{request.title}</h1>
          <p>
            {t.greeting} {recipient.contact_name} ({recipient.company_name}) — <strong>{workspace.name}</strong> {t.intro}
          </p>
          <p className="muted small">
            <span data-testid="portal-progress">
              {approved}/{items.length}
            </span>{' '}
            {t.progress} · {t.maxSize}: {maxMb} MB · {t.privacyNote}
          </p>
        </div>
        <Flash d={d} params={await searchParams} />

        {items.map((i) => {
          const status = displayStatus(i, today);
          const open = canUpload(i, today);
          const cta = status === 'rejected' ? t.reupload : status === 'expired' || status === 'expiring_soon' ? t.renew : status === 'uploaded' ? t.replace : t.upload;
          return (
            <section key={i.id} id={`item-${i.id}`} className="card doc" data-status={status} data-testid="portal-item" data-item={i.name}>
              <div className="row between">
                <h2 style={{ margin: 0 }}>{i.name}</h2>
                <span className="row">
                  <span className="tag">{i.required ? d.common.required : d.common.optional}</span>
                  <StatusBadge d={d} status={status} />
                </span>
              </div>

              {status === 'rejected' && i.reject_reason && (
                <p className="reason" style={{ marginTop: 12 }} data-testid="reject-reason">
                  <strong>{t.rejectedBecause}:</strong> {i.reject_reason}
                </p>
              )}
              {status === 'approved' && (
                <p className="muted small" style={{ margin: '10px 0 0' }}>
                  {t.lockedNote}
                </p>
              )}
              {status === 'uploaded' && (
                <p className="muted small" style={{ margin: '10px 0 0' }}>
                  {t.waitingNote}
                </p>
              )}
              {status === 'expired' && (
                <p className="reason" style={{ marginTop: 12 }}>
                  {t.expiredNote}
                </p>
              )}
              {status === 'expiring_soon' && (
                <p className="notice" style={{ marginTop: 12 }}>
                  {t.expiringNote}
                </p>
              )}

              {i.file && (
                <p className="small muted" style={{ margin: '10px 0 0' }}>
                  {t.uploadedFile}: {i.file.original_name}
                  {i.expires_on ? ` · ${t.expiryDate}: ${i.expires_on}` : ''}
                </p>
              )}

              {open && (
                <form action={`/api/r/${token}/upload`} method="post" encType="multipart/form-data" className="form-grid" style={{ marginTop: 14 }}>
                  <input type="hidden" name="itemId" value={i.id} />
                  <div>
                    <label htmlFor={`file-${i.id}`}>{t.file} (PDF, JPG, PNG)</label>
                    <input id={`file-${i.id}`} name="file" type="file" required accept="application/pdf,image/jpeg,image/png,.pdf,.jpg,.jpeg,.png" />
                  </div>
                  <div>
                    <label htmlFor={`exp-${i.id}`}>
                      {t.expiryDate} ({i.requires_expiry ? d.common.required : d.common.optional})
                    </label>
                    <input id={`exp-${i.id}`} name="expiresOn" type="date" min={today} required={Boolean(i.requires_expiry)} />
                  </div>
                  <div>
                    <button className="btn">{cta}</button>
                  </div>
                </form>
              )}
            </section>
          );
        })}

        <footer className="small muted row">
          <span>
            {t.poweredBy} <Link href="/">DocCollect</Link>
          </span>
          <LegalLinks d={d} />
        </footer>
      </main>
    </div>
  );
}
