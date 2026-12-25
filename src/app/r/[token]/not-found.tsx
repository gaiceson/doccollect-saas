import { getI18n } from '@/lib/i18n/server';

/** Shown (HTTP 404) for forged, revoked or archived magic links — deliberately without saying which. */
export default async function PortalNotFound() {
  const { d } = await getI18n();
  return (
    <main className="auth" id="main">
      <div className="card" data-testid="portal-invalid">
        <h1>{d.portal.invalidTitle}</h1>
        <p className="muted">{d.portal.invalidBody}</p>
      </div>
    </main>
  );
}
