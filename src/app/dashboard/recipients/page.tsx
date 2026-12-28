import { createRecipientAction, deleteRecipientAction } from '@/app/actions';
import { Flash, type SearchParams } from '@/components/Flash';
import { requireAuth } from '@/lib/auth/current';
import { getDb } from '@/lib/db';
import { LOCALE_NAMES, LOCALES } from '@/lib/i18n/config';
import { getI18n } from '@/lib/i18n/server';
import { limitsFor } from '@/lib/plans';
import { listRecipients } from '@/lib/services/recipients';

export default async function RecipientsPage({ searchParams }: { searchParams: Promise<SearchParams> }) {
  const { workspace } = await requireAuth();
  const { d, locale } = await getI18n();
  const t = d.recipients;
  const rows = listRecipients(getDb(), workspace.id);
  const limit = limitsFor(workspace).recipients;

  return (
    <div className="stack">
      <header className="page-head">
        <h1>{t.title}</h1>
        <p className="muted">
          {t.subtitle}{' '}
          <span data-testid="recipient-usage">
            ({rows.length} / {Number.isFinite(limit) ? limit : d.dash.unlimited} {t.usage})
          </span>
        </p>
      </header>
      <Flash d={d} params={await searchParams} />

      <section className="card">
        <h2>{t.new}</h2>
        <form action={createRecipientAction} className="form-grid">
          <div>
            <label htmlFor="companyName">{t.company}</label>
            <input id="companyName" name="companyName" type="text" required maxLength={120} placeholder={t.companyPh} />
          </div>
          <div>
            <label htmlFor="contactName">{t.contact}</label>
            <input id="contactName" name="contactName" type="text" required maxLength={120} placeholder={t.contactPh} />
          </div>
          <div>
            <label htmlFor="email">{t.email}</label>
            <input id="email" name="email" type="email" required maxLength={254} placeholder={t.emailPh} />
          </div>
          <div>
            <label htmlFor="locale">{t.locale}</label>
            <select id="locale" name="locale" defaultValue={locale}>
              {LOCALES.map((l) => (
                <option key={l} value={l}>
                  {LOCALE_NAMES[l]}
                </option>
              ))}
            </select>
          </div>
          <div>
            <button className="btn">{t.create}</button>
          </div>
        </form>
      </section>

      <section className="card">
        {rows.length === 0 ? (
          <p className="empty">{t.empty}</p>
        ) : (
          <div className="table-wrap">
            <table>
              <thead>
                <tr>
                  <th>{t.company}</th>
                  <th>{t.contact}</th>
                  <th>{t.email}</th>
                  <th>{t.requests}</th>
                  <th>{d.common.actions}</th>
                </tr>
              </thead>
              <tbody>
                {rows.map((r) => (
                  <tr key={r.id} data-testid="recipient-row">
                    <td>
                      <strong>{r.company_name}</strong>
                    </td>
                    <td>{r.contact_name}</td>
                    <td>{r.email}</td>
                    <td>{r.request_count}</td>
                    <td>
                      {r.request_count === 0 && (
                        <form action={deleteRecipientAction}>
                          <input type="hidden" name="id" value={r.id} />
                          <button className="btn btn-ghost btn-sm">{d.common.delete}</button>
                        </form>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </div>
  );
}
