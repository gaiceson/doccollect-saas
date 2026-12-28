import type { Metadata } from 'next';
import Link from 'next/link';
import { redirect } from 'next/navigation';
import { loginAction } from '@/app/actions';
import { Flash, type SearchParams } from '@/components/Flash';
import { getAuth } from '@/lib/auth/current';
import { getI18n } from '@/lib/i18n/server';

export async function generateMetadata(): Promise<Metadata> {
  return { title: (await getI18n()).d.auth.loginCta };
}

export default async function LoginPage({ searchParams }: { searchParams: Promise<SearchParams> }) {
  if (await getAuth()) redirect('/dashboard');
  const { d } = await getI18n();
  return (
    <div className="auth">
      <div className="card">
        <h1>{d.auth.loginTitle}</h1>
        <Flash d={d} params={await searchParams} />
        <form action={loginAction}>
          <div className="field">
            <label htmlFor="email">{d.auth.email}</label>
            <input id="email" name="email" type="email" autoComplete="email" required maxLength={254} />
          </div>
          <div className="field">
            <label htmlFor="password">{d.auth.password}</label>
            <input id="password" name="password" type="password" autoComplete="current-password" required maxLength={200} />
          </div>
          <button className="btn" style={{ width: '100%' }}>
            {d.auth.loginCta}
          </button>
        </form>
        <p className="small muted" style={{ margin: '16px 0 0' }}>
          {d.auth.noAccount} <Link href="/signup">{d.nav.signup}</Link>
        </p>
      </div>
    </div>
  );
}
