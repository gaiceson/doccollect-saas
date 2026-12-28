import Link from 'next/link';
import { createSampleRequestAction } from '@/app/actions';
import { Flash, type SearchParams } from '@/components/Flash';
import { ReviewForms } from '@/components/ReviewForms';
import { StatusBadge } from '@/components/StatusBadge';
import { requireAuth } from '@/lib/auth/current';
import { getDb } from '@/lib/db';
import { formatDateTime } from '@/lib/i18n';
import { getI18n } from '@/lib/i18n/server';
import { limitsFor } from '@/lib/plans';
import { getOverview } from '@/lib/services/dashboard';

export default async function OverviewPage({ searchParams }: { searchParams: Promise<SearchParams> }) {
  const { user, workspace } = await requireAuth();
  const { d } = await getI18n();
  const o = getOverview(getDb(), workspace.id);
  const limits = limitsFor(workspace);
  const cap = (n: number) => (Number.isFinite(n) ? String(n) : d.dash.unlimited);
  const t = d.dash;
  const firstRun = o.activeRequests === 0 && o.recipients === 0;
  const stepHrefs = ['/dashboard/recipients', '/dashboard/requests', '#review'];

  return (
    <div className="stack">
      <header className="page-head row between">
        <div>
          <h1>{t.title}</h1>
          <p className="muted">
            {t.welcome}, {user.name}.
          </p>
        </div>
        <Link href="/dashboard/requests" className="btn" data-testid="new-request">
          + {t.newRequest}
        </Link>
      </header>
      <Flash d={d} params={await searchParams} />

      {firstRun && (
        <section className="card onboard" data-testid="onboarding" aria-labelledby="onboard-title">
          <h2 id="onboard-title">{t.onboardTitle}</h2>
          <p className="onboard-intro">{t.onboardIntro}</p>
          <ol className="onboard-steps">
            {t.onboardSteps.map((s, i) => (
              <li key={s.title}>
                <Link href={stepHrefs[i]!} data-testid="onboard-step">
                  <span className="onboard-num" aria-hidden="true">
                    {i + 1}
                  </span>
                  <strong>{s.title}</strong>
                  <span className="small">{s.body}</span>
                </Link>
              </li>
            ))}
          </ol>
          <div className="row">
            <Link href="/dashboard/requests" className="btn btn-lg" data-testid="onboard-first">
              + {t.onboardFirst}
            </Link>
            <form action={createSampleRequestAction}>
              <button className="btn btn-ghost btn-lg" data-testid="onboard-sample">
                {t.onboardSample}
              </button>
            </form>
          </div>
          <p className="hint">{t.onboardSampleHint}</p>
        </section>
      )}

      <section className="stats" aria-label={t.title}>
        <div className="card stat">
          <div className="num" data-testid="stat-completion">
            {o.completionPct}%
          </div>
          <div className="lbl">
            {t.completion} · {o.items.approved}/{o.items.total} {t.completionHint}
          </div>
          <div className="progress" style={{ marginTop: 10 }} role="img" aria-label={`${o.completionPct}%`}>
            <span style={{ width: `${o.completionPct}%` }} />
          </div>
        </div>
        <div className="card stat">
          <div className="num">{o.activeRequests}</div>
          <div className="lbl">{t.activeRequests}</div>
        </div>
        <div className="card stat">
          <div className="num" data-testid="stat-review">
            {o.items.uploaded}
          </div>
          <div className="lbl">{t.awaitingReview}</div>
        </div>
        <div className="card stat">
          <div className="num">{o.expiringSoon}</div>
          <div className="lbl">{t.expiringSoon}</div>
        </div>
        <div className="card stat">
          <div className="num">{o.expired}</div>
          <div className="lbl">{t.expired}</div>
        </div>
      </section>

      <section className="card" id="review">
        <h2>{t.reviewQueue}</h2>
        {o.reviewQueue.length === 0 ? (
          <p className="empty">{t.reviewEmpty}</p>
        ) : (
          <div className="table-wrap">
            <table>
              <thead>
                <tr>
                  <th>{d.requests.document}</th>
                  <th>{d.requests.recipient}</th>
                  <th>{d.review.file}</th>
                  <th>{d.review.expires}</th>
                  <th>{d.review.uploadedAt}</th>
                  <th>{d.common.actions}</th>
                </tr>
              </thead>
              <tbody>
                {o.reviewQueue.map((r) => (
                  <tr key={r.item_id} data-testid="review-row">
                    <td>
                      <strong>{r.document}</strong>
                      <div className="small">
                        <Link href={`/dashboard/requests/${r.request_id}`}>{r.request_title}</Link>
                      </div>
                    </td>
                    <td>{r.company_name}</td>
                    <td>{r.file_id ? <a href={`/api/files/${r.file_id}`}>{r.file_name}</a> : d.common.none}</td>
                    <td>{r.expires_on ?? d.common.none}</td>
                    <td className="small">{r.uploaded_at ? formatDateTime(r.uploaded_at) : d.common.none}</td>
                    <td>
                      <ReviewForms d={d} itemId={r.item_id} fileId={r.file_id ?? ''} back="/dashboard" canApprove />
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      <div className="grid-3">
        <section className="card">
          <h2>{t.breakdown}</h2>
          {(['pending', 'uploaded', 'approved', 'rejected'] as const).map((s) => (
            <p key={s} className="row between" style={{ margin: '0 0 8px' }}>
              <StatusBadge d={d} status={s} />
              <strong>{o.items[s]}</strong>
            </p>
          ))}
        </section>
        <section className="card">
          <h2>{t.planUsage}</h2>
          <p>
            <strong>
              {o.activeRequests} / {cap(limits.activeRequests)}
            </strong>{' '}
            <span className="muted">{d.requests.usage}</span>
          </p>
          <p>
            <strong>
              {o.recipients} / {cap(limits.recipients)}
            </strong>{' '}
            <span className="muted">{d.recipients.usage}</span>
          </p>
          <Link href="/dashboard/billing" className="btn btn-ghost btn-sm">
            {d.nav.billing}
          </Link>
        </section>
        <section className="card">
          <h2>{t.getStartedTitle}</h2>
          <ol style={{ paddingLeft: '1.2em', margin: 0 }}>
            <li>
              <Link href="/dashboard/recipients">{t.getStarted[0]}</Link>
            </li>
            <li>
              <Link href="/dashboard/requests">{t.getStarted[1]}</Link>
            </li>
            <li>{t.getStarted[2]}</li>
          </ol>
        </section>
      </div>
    </div>
  );
}
