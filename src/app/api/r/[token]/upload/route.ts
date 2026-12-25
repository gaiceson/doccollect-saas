import { getDb } from '@/lib/db';
import { AppError, attempt, type ErrorCode } from '@/lib/errors';
import { parseFormData, readBodyCapped, seeOther } from '@/lib/http';
import { ABSOLUTE_MAX_FILE_BYTES } from '@/lib/plans';
import { clientIp, hit } from '@/lib/rate-limit';
import { parseRequestToken } from '@/lib/tokens';
import { submitUpload } from '@/lib/services/uploads';

export const dynamic = 'force-dynamic';

/** Multipart overhead allowance on top of the largest permitted file. */
const BODY_CAP = ABSOLUTE_MAX_FILE_BYTES + 1024 * 1024;

/** Recipient upload endpoint. Authorised solely by the magic-link token in the path. */
export async function POST(req: Request, ctx: { params: Promise<{ token: string }> }) {
  const { token } = await ctx.params;
  const parsed = parseRequestToken(token);
  if (!parsed) return Response.json({ error: 'link_invalid' }, { status: 404 });

  const fail = (code: ErrorCode, itemId = '') => seeOther(`/r/${token}?error=${code}${itemId ? `#item-${itemId}` : ''}`);
  const db = getDb();
  const ip = clientIp(req.headers);
  if (!hit(db, 'uploadIp', ip).ok || !hit(db, 'uploadRequest', parsed.requestId).ok) return fail('rate_limited');

  const body = await readBodyCapped(req, BODY_CAP);
  if (!body) return fail('file_too_large');
  const form = await parseFormData(body, req.headers.get('content-type'));
  if (!form) return fail('invalid_input');

  const itemIdRaw = form.get('itemId');
  const itemId = typeof itemIdRaw === 'string' && /^[A-Za-z0-9_-]{22}$/.test(itemIdRaw) ? itemIdRaw : '';
  const expiresOnRaw = form.get('expiresOn');
  const file = form.get('file');

  const result = await attempt(async () => {
    if (!itemId) throw new AppError('not_found');
    if (!(file instanceof File) || file.size === 0) throw new AppError('file_missing');
    return submitUpload(db, {
      token,
      itemId,
      filename: file.name,
      bytes: new Uint8Array(await file.arrayBuffer()),
      expiresOn: typeof expiresOnRaw === 'string' ? expiresOnRaw : '',
      ip,
    });
  });
  return result.ok ? seeOther(`/r/${token}?ok=uploaded#item-${itemId}`) : fail(result.code, itemId);
}
