import Link from 'next/link';
import { renameWorkspaceAction, updateBrandingAction } from '@/app/actions';
import { Flash, type SearchParams } from '@/components/Flash';
import { requireAuth } from '@/lib/auth/current';
import { getI18n } from '@/lib/i18n/server';
import { limitsFor } from '@/lib/plans';

export default async function SettingsPage({ searchParams }: { searchParams: Promise<SearchParams> }) {
  const { user, workspace } = await requireAuth();
  const { d } = await getI18n();
  const t = d.settings;
  const whiteLabel = limitsFor(workspace).whiteLabel;

  return (
    <div className="stack">
      <header className="page-head">
        <h1>{t.title}</h1>
      </header>
      <Flash d={d} params={await searchParams} />

      <section className="card">
        <h2>{t.workspace}</h2>
        <form action={renameWorkspaceAction} className="form-grid">
          <div>
            <label htmlFor="wsname">{t.workspaceName}</label>
            <input id="wsname" name="name" type="text" required maxLength={100} placeholder={d.auth.ph.workspaceName} defaultValue={workspace.name} />
          </div>
          <div>
            <button className="btn">{d.common.save}</button>
          </div>
        </form>
        <p className="hint">
          {t.account}: {user.name} · {user.email}
        </p>
      </section>

      <section className="card">
        <h2>{t.branding}</h2>
        <p className="muted">{t.brandingHint}</p>
        {whiteLabel ? (
          <form action={updateBrandingAction} className="form-grid">
            <div>
              <label htmlFor="color">{t.color}</label>
              <input id="color" name="color" type="text" pattern="#[0-9a-fA-F]{6}" placeholder="#1f4e79" defaultValue={workspace.brand_color ?? ''} />
            </div>
            <div>
              <label htmlFor="logo">{t.logo}</label>
              <input id="logo" name="logo" type="file" accept="image/png,image/jpeg" />
            </div>
            {workspace.brand_logo_key && (
              <div>
                <label className="check">
                  <input type="checkbox" name="removeLogo" /> {t.removeLogo}
                </label>
              </div>
            )}
            <div>
              <button className="btn">{d.common.save}</button>
            </div>
          </form>
        ) : (
          <div className="notice" data-testid="branding-locked">
            <p>{t.brandingLocked}</p>
            <Link href="/dashboard/billing" className="btn btn-sm">
              {d.common.upgrade}
            </Link>
          </div>
        )}
      </section>
    </div>
  );
}
