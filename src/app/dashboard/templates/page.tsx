import Link from 'next/link';
import { createTemplateAction } from '@/app/actions';
import { Flash, type SearchParams } from '@/components/Flash';
import { requireAuth } from '@/lib/auth/current';
import { getDb } from '@/lib/db';
import { getI18n } from '@/lib/i18n/server';
import { listTemplates } from '@/lib/services/templates';

export default async function TemplatesPage({ searchParams }: { searchParams: Promise<SearchParams> }) {
  const { workspace } = await requireAuth();
  const { d } = await getI18n();
  const t = d.templates;
  const templates = listTemplates(getDb(), workspace.id);

  return (
    <div className="stack">
      <header className="page-head">
        <h1>{t.title}</h1>
        <p className="muted">{t.subtitle}</p>
      </header>
      <Flash d={d} params={await searchParams} />

      <section className="card">
        <h2>{t.new}</h2>
        <form action={createTemplateAction} className="form-grid">
          <div>
            <label htmlFor="name">{t.name}</label>
            <input id="name" name="name" type="text" required maxLength={120} placeholder={t.namePh} />
          </div>
          <div>
            <label htmlFor="description">{t.description}</label>
            <input id="description" name="description" type="text" maxLength={300} placeholder={t.descriptionPh} />
          </div>
          <div>
            <button className="btn">{t.create}</button>
          </div>
        </form>
      </section>

      <div className="grid-3">
        {templates.map((tpl) => (
          <section className="card" key={tpl.id} data-testid="template-card">
            <div className="row between">
              <h3 style={{ margin: 0 }}>{tpl.name}</h3>
              <Link href={`/dashboard/templates/${tpl.id}`} className="btn btn-ghost btn-sm">
                {t.edit}
              </Link>
            </div>
            <p className="muted small">{tpl.description}</p>
            {tpl.items.length === 0 ? (
              <p className="muted small">{t.noItems}</p>
            ) : (
              <ul style={{ paddingLeft: '1.1em', margin: 0 }}>
                {tpl.items.map((i) => (
                  <li key={i.id}>
                    {i.name} <span className="tag">{i.required ? d.common.required : d.common.optional}</span> {i.requires_expiry ? <span className="tag">{t.expiryTag}</span> : null}
                  </li>
                ))}
              </ul>
            )}
          </section>
        ))}
      </div>
    </div>
  );
}
