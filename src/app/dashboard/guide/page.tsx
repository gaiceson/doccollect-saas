import Link from 'next/link';
import { ContactButton } from '@/components/ContactButton';
import { requireAuth } from '@/lib/auth/current';
import { getDb } from '@/lib/db';
import { getI18n } from '@/lib/i18n/server';
import { listTemplates } from '@/lib/services/templates';

export default async function GuidePage() {
  const { workspace } = await requireAuth();
  const { d } = await getI18n();
  const t = d.guide;
  const firstTemplate = listTemplates(getDb(), workspace.id)[0];
  const stepHrefs = ['/dashboard/templates', firstTemplate ? `/dashboard/templates/${firstTemplate.id}` : '/dashboard/templates', '/dashboard/requests', '/dashboard#review'];
  const mock = (['approved', 'uploaded', 'pending'] as const).map((status, i) => ({ status, name: d.landing.sample[i]! }));

  return (
    <div className="stack guide">
      <header className="page-head">
        <h1>{t.title}</h1>
        <p className="muted">{t.subtitle}</p>
      </header>

      <section className="card" data-testid="guide-terms" aria-labelledby="guide-terms">
        <h2 id="guide-terms">{t.termsTitle}</h2>
        <dl className="guide-terms">
          {t.terms.map((x) => (
            <div key={x.term} data-testid="guide-term">
              <dt>{x.term}</dt>
              <dd>{x.body}</dd>
            </div>
          ))}
        </dl>
      </section>

      <section className="card" data-testid="guide-steps" aria-labelledby="guide-steps">
        <h2 id="guide-steps">{t.stepsTitle}</h2>
        <ol className="guide-steps">
          {t.steps.map((s, i) => (
            <li key={s.title} data-testid="guide-step">
              <span className="onboard-num" aria-hidden="true">
                {i + 1}
              </span>
              <div>
                <strong>{s.title}</strong>
                <p className="small">{s.body}</p>
              </div>
              <Link href={stepHrefs[i]!} className="btn btn-ghost btn-sm" data-testid="guide-go" aria-label={`${t.go}: ${s.title}`}>
                {t.go} →
              </Link>
            </li>
          ))}
        </ol>
      </section>

      <section className="card guide-preview" data-testid="guide-preview" aria-labelledby="guide-preview">
        <div>
          <h2 id="guide-preview">{t.previewTitle}</h2>
          <p className="onboard-intro">{t.previewBody}</p>
          <p className="hint">{t.previewHint}</p>
          <p style={{ margin: '14px 0 0' }}>
            <Link href="/dashboard/requests" className="btn btn-ghost btn-sm">
              {t.previewCta} →
            </Link>
          </p>
        </div>
        {/* Illustration only: a miniature of the recipient portal, built from already-translated strings. */}
        <div className="guide-mock" aria-hidden="true" data-testid="guide-mock">
          <div className="guide-mock-head">
            <strong>{workspace.name}</strong>
            <span className="small">{d.portal.title}</span>
          </div>
          {mock.map((m) => (
            <div key={m.name} className="guide-mock-row">
              <span>{m.name}</span>
              {m.status === 'pending' ? <span className="guide-mock-btn">{d.portal.upload}</span> : <span className={`badge badge-${m.status}`}>{d.status[m.status]}</span>}
            </div>
          ))}
        </div>
      </section>

      <section className="card" data-testid="guide-faq" aria-labelledby="guide-faq">
        <h2 id="guide-faq">{t.faqTitle}</h2>
        <div className="faq">
          {t.faq.map((f) => (
            <details key={f.q} data-testid="guide-faq-item">
              <summary>{f.q}</summary>
              <p>{f.a}</p>
            </details>
          ))}
        </div>
        <div className="row between guide-contact">
          <div>
            <strong>{t.contactTitle}</strong>
            <p className="small muted" style={{ margin: 0 }}>
              {t.contactBody}
            </p>
          </div>
          <ContactButton className="btn" />
        </div>
      </section>
    </div>
  );
}
