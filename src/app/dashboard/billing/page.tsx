import { Flash, type SearchParams } from '@/components/Flash';
import { PricingCards } from '@/components/PricingCards';
import { LegalLinks } from '@/components/SiteChrome';
import { requireAuth } from '@/lib/auth/current';
import { billingConfigured, billingPortalUrl } from '@/lib/billing/creem';
import { hasLiveSubscription } from '@/lib/billing/webhook';
import { getI18n } from '@/lib/i18n/server';
import { effectivePlan } from '@/lib/plans';

export default async function BillingPage({ searchParams }: { searchParams: Promise<SearchParams> }) {
  const { workspace } = await requireAuth();
  const { d } = await getI18n();
  const t = d.billing;
  const plan = effectivePlan(workspace);
  const configured = billingConfigured();
  const portal = billingPortalUrl();
  // A cancelled plan whose paid period has run out is, in effect, expired.
  const status = plan === 'free' && workspace.plan !== 'free' ? 'expired' : workspace.plan_status;

  return (
    <div className="stack">
      <header className="page-head">
        <h1>{t.title}</h1>
        <p className="muted">{t.subtitle}</p>
      </header>
      <Flash d={d} params={await searchParams} />

      <section className="card">
        <p style={{ margin: 0 }}>
          {t.currentPlan}: <strong data-testid="current-plan">{d.pricing[plan].name}</strong> · {t.status}: {t.statuses[status] ?? status}
          {plan !== 'free' && workspace.plan_expires_at ? ` · ${t.accessUntil} ${new Date(workspace.plan_expires_at).toISOString().slice(0, 10)}` : ''}
        </p>
      </section>

      {!configured && <p className="notice">{t.notConfigured}</p>}
      <PricingCards d={d} current={plan} canCheckout={configured} inPlaceUpgrade={hasLiveSubscription(workspace)} />

      {portal && (
        <section className="card">
          <h2>{t.manage}</h2>
          <p className="muted">{t.manageHint}</p>
          <a href={portal} className="btn btn-ghost" target="_blank" rel="noopener noreferrer" data-testid="billing-portal">
            {t.manage}
          </a>
        </section>
      )}

      <p className="small muted row" data-testid="billing-legal">
        {t.legal} <LegalLinks d={d} />
      </p>
    </div>
  );
}
