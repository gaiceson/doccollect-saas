import Link from 'next/link';
import { notFound } from 'next/navigation';
import { archiveRequestAction, regenerateLinkAction, resendInviteAction } from '@/app/actions';
import { Flash, type SearchParams } from '@/components/Flash';
import { ReviewForms } from '@/components/ReviewForms';
import { StatusBadge } from '@/components/StatusBadge';
import { requireAuth } from '@/lib/auth/current';
import { getDb } from '@/lib/db';
import { formatBytes, formatDateTime } from '@/lib/i18n';
import { getI18n } from '@/lib/i18n/server';
import { displayStatus, todayIso } from '@/lib/status';
import { getRequestDetail, portalLink, portalPath } from '@/lib/services/requests';

export default async function RequestPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<SearchParams> }) {
  const { workspace } = await requireAuth();
  const { d } = await getI18n();
  const t = d.requests;
  const db = getDb();
  const detail = getRequestDetail(db, workspace.id, (await params).id);
  if (!detail) notFound();
  const { request, recipient, items } = detail;
  const today = todayIso();
  const active = request.status === 'active';
  const back = `/dashboard/requests/${request.id}`;

  return (
    <div className="stack">
      <header className="page-head">
        <p className="small">
          <Link href="/dashboard/requests">← {t.title}</Link>
        </p>
        <h1>{request.title}</h1>
        <p className="muted">
          {recipient.company_name} · {recipient.contact_name} · {recipient.email} · <span data-testid="request-state">{active ? t.statusActive : t.statusArchived}</span>
        </p>
      </header>
      <Flash d={d} params={await searchParams} />

      <section className="card">
        <h2>{t.magicLink}</h2>
        {active ? (
          <>
            <input type="text" readOnly className="linkbox" value={portalLink(db, request)} aria-label={t.magicLink} data-testid="magic-link" />
            <p className="hint">{t.magicLinkHint}</p>
            <div className="row" style={{ marginTop: 12 }}>
              <a href={portalPath(db, request)} target="_blank" rel="noopener noreferrer" className="btn btn-sm" data-testid="portal-preview">
                {t.preview} ↗
              </a>
              <form action={resendInviteAction}>
                <input type="hidden" name="id" value={request.id} />
                <button className="btn btn-ghost btn-sm">{t.resend}</button>
              </form>
              <form action={regenerateLinkAction}>
                <input type="hidden" name="id" value={request.id} />
                <button className="btn btn-ghost btn-sm">{t.regenerate}</button>
              </form>
              <form action={archiveRequestAction}>
                <input type="hidden" name="id" value={request.id} />
                <button className="btn btn-reject btn-sm">{t.archive}</button>
              </form>
            </div>
          </>
        ) : (
          <p className="notice">{t.linkDisabled}</p>
        )}
      </section>

      <section className="card">
        <h2>{t.documents}</h2>
        <div className="table-wrap">
          <table>
            <thead>
              <tr>
                <th>{t.document}</th>
                <th>{t.state}</th>
                <th>{d.review.file}</th>
                <th>{d.review.expires}</th>
                <th>{d.common.actions}</th>
              </tr>
            </thead>
            <tbody>
              {items.map((i) => {
                const status = displayStatus(i, today);
                return (
                  <tr key={i.id} data-testid="item-row" data-item={i.name}>
                    <td>
                      <strong>{i.name}</strong>
                      <div>
                        <span className="tag">{i.required ? d.common.required : d.common.optional}</span> {i.requires_expiry ? <span className="tag">{d.templates.expiryTag}</span> : null}
                      </div>
                    </td>
                    <td>
                      <StatusBadge d={d} status={status} />
                      {i.status === 'rejected' && i.reject_reason && (
                        <div className="small" style={{ marginTop: 6 }}>
                          {t.reason}: {i.reject_reason}
                        </div>
                      )}
                    </td>
                    <td>
                      {i.file ? (
                        <>
                          <a href={`/api/files/${i.file.id}`}>{i.file.original_name}</a>
                          <div className="small muted">
                            {formatBytes(i.file.size)} · {formatDateTime(i.file.created_at)}
                          </div>
                        </>
                      ) : (
                        <span className="muted">{t.noFile}</span>
                      )}
                    </td>
                    <td>{i.expires_on ?? d.common.none}</td>
                    <td>{active && (i.status === 'uploaded' || i.status === 'approved') && <ReviewForms d={d} itemId={i.id} fileId={i.current_file_id ?? ''} back={back} canApprove={i.status === 'uploaded'} />}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
}
