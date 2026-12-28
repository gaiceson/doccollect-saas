import Link from 'next/link';
import { notFound } from 'next/navigation';
import { addTemplateItemAction, deleteTemplateAction, deleteTemplateItemAction } from '@/app/actions';
import { Flash, type SearchParams } from '@/components/Flash';
import { requireAuth } from '@/lib/auth/current';
import { getDb } from '@/lib/db';
import { getI18n } from '@/lib/i18n/server';
import { getTemplate } from '@/lib/services/templates';

export default async function TemplatePage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<SearchParams> }) {
  const { workspace } = await requireAuth();
  const { d } = await getI18n();
  const t = d.templates;
  const tpl = getTemplate(getDb(), workspace.id, (await params).id);
  if (!tpl) notFound();

  return (
    <div className="stack">
      <header className="page-head">
        <p className="small">
          <Link href="/dashboard/templates">← {t.title}</Link>
        </p>
        <h1>{tpl.name}</h1>
        <p className="muted">{tpl.description}</p>
      </header>
      <Flash d={d} params={await searchParams} />

      <section className="card">
        <h2>{t.items}</h2>
        {tpl.items.length === 0 ? (
          <p className="empty">{t.noItems}</p>
        ) : (
          <div className="table-wrap">
            <table>
              <thead>
                <tr>
                  <th>{t.itemName}</th>
                  <th>{t.itemRequired}</th>
                  <th>{t.itemExpiry}</th>
                  <th>{d.common.actions}</th>
                </tr>
              </thead>
              <tbody>
                {tpl.items.map((i) => (
                  <tr key={i.id} data-testid="template-item">
                    <td>{i.name}</td>
                    <td>{i.required ? d.common.yes : d.common.no}</td>
                    <td>{i.requires_expiry ? d.common.yes : d.common.no}</td>
                    <td>
                      <form action={deleteTemplateItemAction}>
                        <input type="hidden" name="id" value={i.id} />
                        <input type="hidden" name="templateId" value={tpl.id} />
                        <button className="btn btn-ghost btn-sm">{d.common.delete}</button>
                      </form>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      <section className="card">
        <h2>{t.addItem}</h2>
        <form action={addTemplateItemAction} className="form-grid">
          <input type="hidden" name="templateId" value={tpl.id} />
          <div>
            <label htmlFor="itemName">{t.itemName}</label>
            <input id="itemName" name="name" type="text" required maxLength={160} placeholder={t.itemNamePh} />
          </div>
          <div>
            <label className="check">
              <input type="checkbox" name="required" defaultChecked /> {t.itemRequired}
            </label>
          </div>
          <div>
            <label className="check">
              <input type="checkbox" name="requiresExpiry" /> {t.itemExpiry}
            </label>
          </div>
          <div>
            <button className="btn">{t.addItem}</button>
          </div>
        </form>
      </section>

      <form action={deleteTemplateAction}>
        <input type="hidden" name="id" value={tpl.id} />
        <button className="btn btn-reject btn-sm">{t.deleteTemplate}</button>
      </form>
    </div>
  );
}
