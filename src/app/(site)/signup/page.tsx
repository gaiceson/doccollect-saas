import type { Metadata } from 'next';
import Link from 'next/link';
import { redirect } from 'next/navigation';
import { signupAction } from '@/app/actions';
import { Flash, type SearchParams } from '@/components/Flash';
import { SocialButtons } from '@/components/SocialButtons';
import { getAuth } from '@/lib/auth/current';
import { allowSignup } from '@/lib/env';
import { getI18n } from '@/lib/i18n/server';
import { isPaidPlan } from '@/lib/plans';

export async function generateMetadata(): Promise<Metadata> {
  return { title: (await getI18n()).d.auth.signupCta };
}

export default async function SignupPage({ searchParams }: { searchParams: Promise<SearchParams> }) {
  const params = await searchParams;
  // A paid plan picked on the landing page is carried through sign-up to the billing page.
  const plan = isPaidPlan(params.plan) ? params.plan : null;
  if (await getAuth()) redirect(plan ? `/dashboard/billing?plan=${plan}` : '/dashboard');
  const { d, locale } = await getI18n();
  const a = d.auth;
  return (
    <div className="auth">
      <div className="card">
        <h1>{a.signupTitle}</h1>
        <Flash d={d} params={params} />
        {allowSignup() ? (
          <>
            <SocialButtons d={d} locale={locale} plan={plan} />
            <form action={signupAction}>
              {plan && <input type="hidden" name="plan" value={plan} />}
              <div className="field">
                <label htmlFor="name">{a.name}</label>
                <input id="name" name="name" type="text" autoComplete="name" required maxLength={100} placeholder={a.ph.name} />
              </div>
              <div className="field">
                <label htmlFor="workspaceName">{a.workspaceName}</label>
                <input id="workspaceName" name="workspaceName" type="text" autoComplete="organization" required maxLength={100} placeholder={a.ph.workspaceName} />
              </div>
              <div className="field">
                <label htmlFor="email">{a.email}</label>
                <input id="email" name="email" type="email" autoComplete="email" required maxLength={254} placeholder={a.ph.email} />
              </div>
              <div className="field">
                <label htmlFor="password">{a.password}</label>
                <input id="password" name="password" type="password" autoComplete="new-password" required minLength={8} maxLength={200} placeholder={a.ph.password} aria-describedby="pw-hint" />
                <p className="hint" id="pw-hint">
                  {a.passwordHint}
                </p>
              </div>
              <button className="btn" style={{ width: '100%' }}>
                {a.signupCta}
              </button>
              <p className="hint" style={{ marginTop: 12 }}>
                {a.agree} <Link href="/terms">{d.footer.terms}</Link> {a.and} <Link href="/privacy">{d.footer.privacy}</Link>.
              </p>
            </form>
          </>
        ) : (
          <p className="notice" data-testid="signup-closed">
            {a.signupClosed}
          </p>
        )}
        <p className="small muted" style={{ margin: '16px 0 0' }}>
          {a.haveAccount} <Link href={plan ? `/login?plan=${plan}` : '/login'}>{d.nav.login}</Link>
        </p>
      </div>
    </div>
  );
}
