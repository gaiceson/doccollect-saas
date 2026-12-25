import type { Dict } from '@/lib/i18n';
import { BUSINESS, getLegal, LEGAL_UPDATED, type LegalDoc } from '@/lib/i18n/legal';
import type { Locale } from '@/lib/types';

export function LegalPage({ doc, d, locale }: { doc: LegalDoc; d: Dict; locale: Locale }) {
  const content = getLegal(doc, locale);
  return (
    <article className="narrow legal section">
      <h1>{content.title}</h1>
      <p className="muted small">
        {d.legal.lastUpdated}: {LEGAL_UPDATED}
      </p>
      <p>{content.intro}</p>
      {content.sections.map((s) => (
        <section key={s.heading}>
          <h2>{s.heading}</h2>
          {s.body.map((p) => (
            <p key={p}>{p}</p>
          ))}
        </section>
      ))}
      <section>
        <h2>{d.legal.businessInfo}</h2>
        <dl>
          <dt>{d.footer.company}</dt>
          <dd>{BUSINESS.name}</dd>
          <dt>{d.footer.representative}</dt>
          <dd>{BUSINESS.representative}</dd>
          <dt>{d.footer.regNo}</dt>
          <dd>{BUSINESS.regNo}</dd>
          <dt>{d.footer.address}</dt>
          <dd>
            {BUSINESS.address}
            {locale === 'en' && (
              <>
                <br />
                {BUSINESS.addressEn}
              </>
            )}
          </dd>
          <dt>{d.footer.contact}</dt>
          <dd>
            <a href={`mailto:${BUSINESS.email}`}>{BUSINESS.email}</a>
          </dd>
        </dl>
      </section>
    </article>
  );
}
