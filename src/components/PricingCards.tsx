import Link from 'next/link';
import { startCheckoutAction } from '@/app/actions';
import type { Dict } from '@/lib/i18n';
import { PLAN_PRICES_USD, type Plan } from '@/lib/plans';

const ORDER: Plan[] = ['free', 'pro', 'business'];
const RANK: Record<Plan, number> = { free: 0, pro: 1, business: 2 };

/**
 * Plan cards. On the landing page they link to signup; on the billing page
 * (`current` set) higher tiers render a checkout button.
 */
export function PricingCards({
  d,
  current,
  canCheckout = false,
  inPlaceUpgrade = false,
  selected,
}: {
  d: Dict;
  current?: Plan;
  canCheckout?: boolean;
  inPlaceUpgrade?: boolean;
  /** Plan the visitor picked before signing in; highlighted on the billing page. */
  selected?: Plan | null;
}) {
  return (
    <div className="grid-3">
      {ORDER.map((plan) => {
        const p = d.pricing[plan];
        const isCurrent = current === plan;
        return (
          <section key={plan} className={`card plan${isCurrent ? ' plan-current' : ''}${selected === plan && !isCurrent ? ' plan-selected' : ''}`} data-plan={plan}>
            <h3>{p.name}</h3>
            <p className="muted small">{p.blurb}</p>
            <p className="price">
              ${PLAN_PRICES_USD[plan]}
              <small>{d.pricing.perMonth}</small>
            </p>
            <ul>
              {p.features.map((f) => (
                <li key={f}>{f}</li>
              ))}
            </ul>
            {current === undefined ? (
              <Link href={plan === 'free' ? '/signup' : `/signup?plan=${plan}`} className={`btn${plan === 'pro' ? '' : ' btn-ghost'}`}>
                {plan === 'free' ? d.pricing.startFree : `${d.pricing.choose} ${p.name}`}
              </Link>
            ) : isCurrent ? (
              <span className="badge badge-approved">{d.pricing.current}</span>
            ) : RANK[plan] > RANK[current] && plan !== 'free' ? (
              <form action={startCheckoutAction}>
                <input type="hidden" name="plan" value={plan} />
                <button className="btn" disabled={!canCheckout}>
                  {d.billing.upgradeTo} {p.name}
                </button>
                {inPlaceUpgrade && <p className="hint">{d.billing.prorationHint}</p>}
              </form>
            ) : null}
          </section>
        );
      })}
    </div>
  );
}
