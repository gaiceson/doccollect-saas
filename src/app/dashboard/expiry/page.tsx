import Link from 'next/link';
import { Flash, type SearchParams } from '@/components/Flash';
import { StatusBadge } from '@/components/StatusBadge';
import { requireAuth } from '@/lib/auth/current';
import { getDb } from '@/lib/db';
import { getI18n } from '@/lib/i18n/server';
import { limitsFor } from '@/lib/plans';
import { EXPIRY_FILTERS, listExpiry, toExpiryFilter, type ExpiryFilter } from '@/lib/services/expiry';

export default async function ExpiryPage({ searchParams }: { searchParams: Promise<SearchParams> }) {
  const { workspace } = await requireAuth();
  const { d } = await getI18n();
  const t = d.expiry;
  const params = await searchParams;
  const limits = limitsFor(workspace);
  const filter = toExpiryFilter(params.filter);
  const labels: Record<ExpiryFilter, string> = { all: t.filterAll, '30': t.filter30, '7': t.filter7, expired: t.filterExpired };
  const rows = limits.expiryTracking ? listExpiry(getDb(), workspace.id, filter) : [];

  return (
    <div className="stack">
      <header className="page-head">
        <h1>{t.title}</h1>
        <p className="muted">{t.subtitle}</p>
      </header>
      <Flash d={d} params={params} />

      {!limits.expiryTracking ? (
        <div className="notice" data-testid="expiry-locked">
          <p>{t.locked}</p>
          <Link href="/dashboard/billing" className="btn btn-sm">
            {d.common.upgrade}
          </Link>
        </div>
      ) : (
        <>
          <div className="row between">
            <nav className="tabs" aria-label={t.title}>
              {EXPIRY_FILTERS.map((f) => (
                <Link key={f} href={`/dashboard/expiry?filter=${f}`} aria-current={f === filter ? 'page' : undefined}>
                  {labels[f]}
                </Link>
              ))}
            </nav>
            {limits.csvExport && (
              <a href={`/api/export/expiry?filter=${filter}`} className="btn btn-ghost btn-sm" data-testid="expiry-export">
                {t.export}
              </a>
            )}
          </div>
          <section className="card">
            {rows.length === 0 ? (
              <p className="empty">{t.empty}</p>
            ) : (
              <div className="table-wrap">
                <table>
                  <thead>
                    <tr>
                      <th>{d.requests.document}</th>
                      <th>{d.requests.recipient}</th>
                      <th>{t.expiresOn}</th>
                      <th>{t.daysLeft}</th>
                      <th>{d.requests.state}</th>
                    </tr>
                  </thead>
                  <tbody>
                    {rows.map((r) => (
                      <tr key={r.item_id} data-testid="expiry-row">
                        <td>
                          <strong>{r.document}</strong>
                          <div className="small">
                            <Link href={`/dashboard/requests/${r.request_id}`}>{r.request_title}</Link>
                          </div>
                        </td>
                        <td>
                          {r.company_name}
                          <div className="small muted">{r.email}</div>
                        </td>
                        <td>{r.expires_on}</td>
                        <td>{r.days_left < 0 ? `${-r.days_left} ${t.daysAgo}` : r.days_left}</td>
                        <td>
                          <StatusBadge d={d} status={r.days_left < 0 ? 'expired' : 'expiring_soon'} />
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </section>
        </>
      )}
    </div>
  );
}
