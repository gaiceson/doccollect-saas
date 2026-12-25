import { getAuth } from '@/lib/auth/current';
import { csvResponse } from '@/lib/csv';
import { getDb } from '@/lib/db';
import { limitsFor } from '@/lib/plans';
import { todayIso } from '@/lib/status';
import { expiryCsv, listExpiry, toExpiryFilter } from '@/lib/services/expiry';

export const dynamic = 'force-dynamic';

/** CSV export of the expiry tracker (Pro and Business). */
export async function GET(req: Request) {
  const auth = await getAuth();
  if (!auth) return new Response('Unauthorized', { status: 401 });
  if (!limitsFor(auth.workspace).csvExport) return new Response('Upgrade required', { status: 403 });
  const filter = toExpiryFilter(new URL(req.url).searchParams.get('filter'));
  const rows = listExpiry(getDb(), auth.workspace.id, filter);
  return csvResponse(`doccollect-expiry-${filter}-${todayIso()}.csv`, expiryCsv(rows));
}
