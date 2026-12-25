import Link from 'next/link';
import { getI18n } from '@/lib/i18n/server';

export default async function NotFound() {
  const { d } = await getI18n();
  return (
    <main className="auth" id="main">
      <div className="card">
        <h1>{d.notFound.title}</h1>
        <p className="muted">{d.notFound.body}</p>
        <Link href="/" className="btn">
          {d.notFound.home}
        </Link>
      </div>
    </main>
  );
}
