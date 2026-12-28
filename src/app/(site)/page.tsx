import Link from 'next/link';
import { PricingCards } from '@/components/PricingCards';
import { StatusBadge } from '@/components/StatusBadge';
import { getI18n } from '@/lib/i18n/server';
import type { DisplayStatus } from '@/lib/types';

/** Statuses of the sample checklist in the hero; the document names come from `landing.sample`. */
const SAMPLE: DisplayStatus[] = ['approved', 'expiring_soon', 'uploaded', 'rejected', 'pending'];

export default async function LandingPage() {
  const { d } = await getI18n();
  const l = d.landing;
  return (
    <>
      <div className="wrap hero">
        <div>
          <span className="eyebrow">{l.eyebrow}</span>
          <h1>{l.heroTitle}</h1>
          <p className="lede">{l.heroSub}</p>
          <div className="row">
            <Link href="/signup" className="btn btn-lg">
              {l.ctaPrimary}
            </Link>
            <Link href="/#pricing" className="btn btn-lg btn-ghost">
              {l.ctaSecondary}
            </Link>
          </div>
          <p className="muted small" style={{ marginTop: 14 }}>
            {l.noCard}
          </p>
        </div>
        <div className="sheet" aria-hidden="true">
          <ul>
            {SAMPLE.map((status, i) => (
              <li key={status}>
                <span>{l.sample[i]}</span>
                <StatusBadge d={d} status={status} />
              </li>
            ))}
          </ul>
        </div>
      </div>

      <section className="section" id="features">
        <div className="wrap">
          <p className="muted">{l.industries}</p>
          <h2>{l.featuresTitle}</h2>
          <div className="grid-3">
            {l.features.map((f) => (
              <div className="card" key={f.title}>
                <h3>{f.title}</h3>
                <p className="muted" style={{ margin: 0 }}>
                  {f.body}
                </p>
              </div>
            ))}
          </div>
        </div>
      </section>

      <section className="section">
        <div className="wrap">
          <h2>{l.howTitle}</h2>
          <div className="grid-3">
            {l.steps.map((s, i) => (
              <div key={s.title}>
                <div className="step-num">{String(i + 1).padStart(2, '0')}</div>
                <h3>{s.title}</h3>
                <p className="muted">{s.body}</p>
              </div>
            ))}
          </div>
        </div>
      </section>

      <section className="section" id="pricing">
        <div className="wrap">
          <h2>{l.pricingTitle}</h2>
          <p className="muted">{l.pricingSub}</p>
          <PricingCards d={d} />
        </div>
      </section>
    </>
  );
}
