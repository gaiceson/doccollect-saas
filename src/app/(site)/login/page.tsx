import type { Metadata } from 'next';
import Link from 'next/link';
import { redirect } from 'next/navigation';
import { loginAction } from '@/app/actions';
import { Flash, type SearchParams } from '@/components/Flash';
import { SocialButtons } from '@/components/SocialButtons';
import { getAuth } from '@/lib/auth/current';
import { getI18n } from '@/lib/i18n/server';
import { isPaidPlan } from '@/lib/plans';

export async function generateMetadata(): Promise<Metadata> {
  return { title: (await getI18n()).d.auth.loginCta };
}

export default async function LoginPage({ searchParams }: { searchParams: Promise<SearchParams> }) {
  const params = await searchParams;
  // A paid plan picked on the landing page is carried through sign-in to the billing page.
  const plan = isPaidPlan(params.plan) ? params.plan : null;
  if (await getAuth()) redirect(plan ? `/dashboard/billing?plan=${plan}` : '/dashboard');
  const { d, locale } = await getI18n();
  return (
    <div className="auth">
      <div className="card">
        <h1>{d.auth.loginTitle}</h1>
        <Flash d={d} params={params} />
        <SocialButtons d={d} locale={locale} plan={plan} />
        <form action={loginAction}>
          {plan && <input type="hidden" name="plan" value={plan} />}
          <div className="field">
            <label htmlFor="email">{d.auth.email}</label>
            <input id="email" name="email" type="email" autoComplete="email" required maxLength={254} placeholder={d.auth.ph.email} />
          </div>
          <div className="field">
            <label htmlFor="password">{d.auth.password}</label>
            <input id="password" name="password" type="password" autoComplete="current-password" required maxLength={200} placeholder={d.auth.ph.loginPassword} />
          </div>
          <button className="btn" style={{ width: '100%' }}>
            {d.auth.loginCta}
          </button>
        </form>
        <p className="small muted" style={{ margin: '16px 0 0' }}>
          {d.auth.noAccount} <Link href={plan ? `/signup?plan=${plan}` : '/signup'}>{d.nav.signup}</Link>
        </p>
      </div>
    </div>
  );
}
