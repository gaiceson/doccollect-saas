import { listAudit } from '@/lib/audit';
import { getAuth } from '@/lib/auth/current';
import { csvResponse, toCsv } from '@/lib/csv';
import { getDb } from '@/lib/db';
import { limitsFor } from '@/lib/plans';
import { todayIso } from '@/lib/status';

export const dynamic = 'force-dynamic';

/** CSV export of the audit log (Business). */
export async function GET() {
  const auth = await getAuth();
  if (!auth) return new Response('Unauthorized', { status: 401 });
  if (!limitsFor(auth.workspace).auditExport) return new Response('Upgrade required', { status: 403 });
  const rows = listAudit(getDb(), auth.workspace.id, 50_000);
  const csv = toCsv(
    ['Time (UTC)', 'Actor type', 'Actor', 'Action', 'Entity', 'Entity ID', 'Detail', 'IP'],
    rows.map((r) => [new Date(r.created_at).toISOString(), r.actor_type, r.actor_label, r.action, r.entity_type, r.entity_id, r.detail, r.ip ?? '']),
  );
  return csvResponse(`doccollect-audit-${todayIso()}.csv`, csv);
}
