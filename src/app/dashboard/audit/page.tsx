import { listAudit, type AuditAction } from '@/lib/audit';
import { requireAuth } from '@/lib/auth/current';
import { getDb } from '@/lib/db';
import { formatDateTime } from '@/lib/i18n';
import { getI18n } from '@/lib/i18n/server';
import { limitsFor } from '@/lib/plans';

export default async function AuditPage() {
  const { workspace } = await requireAuth();
  const { d } = await getI18n();
  const t = d.audit;
  const rows = listAudit(getDb(), workspace.id, 200);
  const canExport = limitsFor(workspace).auditExport;

  return (
    <div className="stack">
      <header className="page-head row between">
        <div>
          <h1>{t.title}</h1>
          <p className="muted">{t.subtitle}</p>
        </div>
        {canExport ? (
          <a href="/api/export/audit" className="btn btn-ghost btn-sm" data-testid="audit-export">
            {t.export}
          </a>
        ) : (
          <span className="small muted" data-testid="audit-export-locked">
            {t.exportLocked}
          </span>
        )}
      </header>

      <section className="card">
        {rows.length === 0 ? (
          <p className="empty">{t.empty}</p>
        ) : (
          <div className="table-wrap">
            <table>
              <thead>
                <tr>
                  <th>{t.when}</th>
                  <th>{t.actor}</th>
                  <th>{t.action}</th>
                  <th>{t.detail}</th>
                  <th>{t.ip}</th>
                </tr>
              </thead>
              <tbody>
                {rows.map((r) => (
                  <tr key={r.id} data-testid="audit-row" data-action={r.action}>
                    <td className="small" style={{ whiteSpace: 'nowrap' }}>
                      {formatDateTime(r.created_at)}
                    </td>
                    <td>
                      <span className="tag">{t.actorTypes[r.actor_type]}</span> <span className="small">{r.actor_label}</span>
                    </td>
                    <td>{d.auditActions[r.action as AuditAction] ?? r.action}</td>
                    <td className="small">{r.detail}</td>
                    <td className="mono">{r.ip ?? d.common.none}</td>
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
