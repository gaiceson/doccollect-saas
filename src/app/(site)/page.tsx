import Link from 'next/link';
import { PricingCards } from '@/components/PricingCards';
import { StatusBadge } from '@/components/StatusBadge';
import { getI18n } from '@/lib/i18n/server';
import type { DisplayStatus } from '@/lib/types';

const SAMPLE: { en: string; ko: string; status: DisplayStatus }[] = [
  { en: 'W-8BEN Tax Form', ko: 'W-8BEN 세무 양식', status: 'approved' },
  { en: 'Business License', ko: '사업자등록증', status: 'expiring_soon' },
  { en: 'Certificate of Insurance', ko: '보험 가입 증명서', status: 'uploaded' },
  { en: 'Bank Account Confirmation', ko: '통장 사본', status: 'rejected' },
  { en: 'Signed NDA', ko: '서명된 NDA', status: 'pending' },
];

export default async function LandingPage() {
  const { d, locale } = await getI18n();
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
            {SAMPLE.map((s) => (
              <li key={s.en}>
                <span>{s[locale]}</span>
                <StatusBadge d={d} status={s.status} />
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
