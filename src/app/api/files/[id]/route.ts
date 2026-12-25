import { getAuth } from '@/lib/auth/current';
import { getDb } from '@/lib/db';
import { attachment } from '@/lib/http';
import { getFileForWorkspace } from '@/lib/services/uploads';

export const dynamic = 'force-dynamic';

/** Document download for workspace members. Files of other workspaces are indistinguishable from missing ones. */
export async function GET(_req: Request, ctx: { params: Promise<{ id: string }> }) {
  const auth = await getAuth();
  if (!auth) return new Response('Unauthorized', { status: 401 });
  const { id } = await ctx.params;
  const found = getFileForWorkspace(getDb(), auth.workspace.id, id);
  if (!found) return new Response('Not found', { status: 404 });
  return new Response(new Uint8Array(found.bytes), {
    headers: {
      'Content-Type': found.file.mime,
      'Content-Length': String(found.bytes.byteLength),
      'Content-Disposition': attachment(found.file.original_name),
      'X-Content-Type-Options': 'nosniff',
      'Cache-Control': 'private, no-store',
    },
  });
}
