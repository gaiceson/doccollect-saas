import Link from 'next/link';
import { createRequestAction } from '@/app/actions';
import { Flash, type SearchParams } from '@/components/Flash';
import { requireAuth } from '@/lib/auth/current';
import { getDb } from '@/lib/db';
import { getI18n } from '@/lib/i18n/server';
import { limitsFor } from '@/lib/plans';
import { listRecipients } from '@/lib/services/recipients';
import { listRequests } from '@/lib/services/requests';
import { listTemplates } from '@/lib/services/templates';

export default async function RequestsPage({ searchParams }: { searchParams: Promise<SearchParams> }) {
  const { workspace } = await requireAuth();
  const { d } = await getI18n();
  const t = d.requests;
  const db = getDb();
  const requests = listRequests(db, workspace.id);
  const recipients = listRecipients(db, workspace.id);
  const templates = listTemplates(db, workspace.id);
  const active = requests.filter((r) => r.status === 'active').length;
  const limit = limitsFor(workspace).activeRequests;

  return (
    <div className="stack">
      <header className="page-head">
        <h1>{t.title}</h1>
        <p className="muted">
          {t.subtitle}{' '}
          <span data-testid="request-usage">
            ({active} / {Number.isFinite(limit) ? limit : d.dash.unlimited} {t.usage})
          </span>
        </p>
      </header>
      <Flash d={d} params={await searchParams} />

      <section className="card">
        <h2>{t.new}</h2>
        {recipients.length === 0 ? (
          <p className="notice">
            {t.needRecipient} <Link href="/dashboard/recipients">{d.recipients.new}</Link>
          </p>
        ) : (
          <form action={createRequestAction} className="form-grid">
            <div>
              <label htmlFor="recipientId">{t.recipient}</label>
              <select id="recipientId" name="recipientId" required>
                {recipients.map((r) => (
                  <option key={r.id} value={r.id}>
                    {r.company_name} — {r.contact_name}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label htmlFor="templateId">{t.template}</label>
              <select id="templateId" name="templateId" required>
                {templates.map((tpl) => (
                  <option key={tpl.id} value={tpl.id}>
                    {tpl.name} ({tpl.items.length})
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label htmlFor="title">{t.titleLabel}</label>
              <input id="title" name="title" type="text" maxLength={160} placeholder={t.titlePlaceholder} />
            </div>
            <div>
              <button className="btn">{t.create}</button>
            </div>
          </form>
        )}
      </section>

      <section className="card">
        {requests.length === 0 ? (
          <p className="empty">{t.empty}</p>
        ) : (
          <div className="table-wrap">
            <table>
              <thead>
                <tr>
                  <th>{t.request}</th>
                  <th>{t.recipient}</th>
                  <th>{t.progress}</th>
                  <th>{t.state}</th>
                  <th>{d.common.created}</th>
                </tr>
              </thead>
              <tbody>
                {requests.map((r) => {
                  const pct = r.total === 0 ? 0 : Math.round((r.approved / r.total) * 100);
                  return (
                    <tr key={r.id} data-testid="request-row">
                      <td>
                        <Link href={`/dashboard/requests/${r.id}`}>
                          <strong>{r.title}</strong>
                        </Link>
                      </td>
                      <td>{r.company_name}</td>
                      <td>
                        <div className="row" style={{ flexWrap: 'nowrap' }}>
                          <div className="progress grow" role="img" aria-label={`${pct}%`}>
                            <span style={{ width: `${pct}%` }} />
                          </div>
                          <span className="small">
                            {r.approved}/{r.total}
                          </span>
                          {r.uploaded > 0 && <span className="badge badge-uploaded">{r.uploaded}</span>}
                        </div>
                      </td>
                      <td>{r.status === 'active' ? t.statusActive : t.statusArchived}</td>
                      <td className="small">{new Date(r.created_at).toISOString().slice(0, 10)}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </div>
  );
}
