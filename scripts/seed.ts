/**
 * Creates the first owner account + workspace (works even when ALLOW_SIGNUP=false).
 *   SEED_EMAIL=owner@example.com SEED_PASSWORD='a-strong-password' npm run db:seed
 * Add SEED_DEMO=1 to also create a sample recipient and request.
 */
import { getDb } from '../src/lib/db';
import { AppError } from '../src/lib/errors';
import { getWorkspace, signup } from '../src/lib/services/auth';
import { createRecipient } from '../src/lib/services/recipients';
import { createRequest, portalLink } from '../src/lib/services/requests';
import { listTemplates } from '../src/lib/services/templates';
import { toLocale } from '../src/lib/validate';

// Next.js loads .env for the server; plain Node scripts have to do it themselves.
try {
  process.loadEnvFile('.env');
} catch {
  /* no .env file: rely on the real environment */
}

async function main() {
  const email = process.env.SEED_EMAIL ?? 'owner@example.com';
  const password = process.env.SEED_PASSWORD ?? '';
  if (password.length < 8) {
    console.error('Set SEED_PASSWORD (8+ characters) before running db:seed.');
    process.exit(1);
  }
  const db = getDb();
  try {
    const { workspaceId } = await signup(
      db,
      {
        email,
        password,
        name: process.env.SEED_NAME ?? 'Workspace Owner',
        workspaceName: process.env.SEED_WORKSPACE ?? 'My Company',
        locale: toLocale(process.env.SEED_LOCALE),
      },
      { force: true },
    );
    console.log(`Created owner ${email} with 3 default templates.`);

    if (process.env.SEED_DEMO === '1') {
      const workspace = getWorkspace(db, workspaceId)!;
      const actor = { type: 'system' as const, label: 'seed' };
      const recipientId = createRecipient(db, workspace, actor, { companyName: 'Acme Supplies Ltd.', contactName: 'Jordan Lee', email: 'jordan@example.com', locale: 'en' });
      const requestId = createRequest(db, workspace, actor, { recipientId, templateId: listTemplates(db, workspaceId)[0]!.id });
      console.log(`Demo request link: ${portalLink(db, { id: requestId, token_version: 1 })}`);
    }
  } catch (e) {
    if (e instanceof AppError && e.code === 'email_taken') {
      console.log(`Owner ${email} already exists; nothing to do.`);
      return;
    }
    throw e;
  }
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
