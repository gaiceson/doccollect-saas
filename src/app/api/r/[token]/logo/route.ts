import { getDb } from '@/lib/db';
import { readLogo } from '@/lib/services/branding';
import { resolvePortal } from '@/lib/services/requests';

export const dynamic = 'force-dynamic';

/** White-label logo for a recipient portal (Business plan). */
export async function GET(_req: Request, ctx: { params: Promise<{ token: string }> }) {
  const { token } = await ctx.params;
  const portal = resolvePortal(getDb(), token);
  const logo = portal ? readLogo(portal.workspace) : null;
  if (!logo) return new Response(null, { status: 404 });
  return new Response(new Uint8Array(logo.bytes), {
    headers: { 'Content-Type': logo.mime, 'Cache-Control': 'private, max-age=300', 'X-Content-Type-Options': 'nosniff' },
  });
}
