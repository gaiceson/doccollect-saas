import { configuredProviders, type OAuthProvider } from '@/lib/auth/oauth';
import type { Dict } from '@/lib/i18n';
import type { Locale } from '@/lib/types';

const BRAND: Record<Exclude<OAuthProvider, 'kakao'>, string> = { google: 'Google', microsoft: 'Microsoft', github: 'GitHub' };

function Mark({ provider }: { provider: OAuthProvider }) {
  const common = { width: 18, height: 18, 'aria-hidden': true, focusable: false } as const;
  if (provider === 'google') {
    return (
      <svg {...common} viewBox="0 0 18 18">
        <path fill="#4285F4" d="M17.64 9.2c0-.64-.06-1.25-.16-1.84H9v3.48h4.84a4.14 4.14 0 0 1-1.8 2.72v2.26h2.92c1.7-1.57 2.68-3.88 2.68-6.62z" />
        <path fill="#34A853" d="M9 18c2.43 0 4.47-.8 5.96-2.18l-2.92-2.26c-.8.54-1.84.86-3.04.86-2.34 0-4.33-1.58-5.04-3.7H.96v2.33A9 9 0 0 0 9 18z" />
        <path fill="#FBBC05" d="M3.96 10.72a5.4 5.4 0 0 1 0-3.44V4.95H.96a9 9 0 0 0 0 8.1l3-2.33z" />
        <path fill="#EA4335" d="M9 3.58c1.32 0 2.5.45 3.44 1.35l2.58-2.58A9 9 0 0 0 .96 4.95l3 2.33C4.67 5.16 6.66 3.58 9 3.58z" />
      </svg>
    );
  }
  if (provider === 'microsoft') {
    return (
      <svg {...common} viewBox="0 0 18 18">
        <path fill="#F25022" d="M1 1h7.5v7.5H1z" />
        <path fill="#7FBA00" d="M9.5 1H17v7.5H9.5z" />
        <path fill="#00A4EF" d="M1 9.5h7.5V17H1z" />
        <path fill="#FFB900" d="M9.5 9.5H17V17H9.5z" />
      </svg>
    );
  }
  if (provider === 'github') {
    return (
      <svg {...common} viewBox="0 0 16 16">
        <path
          fill="currentColor"
          d="M8 0a8 8 0 0 0-2.53 15.59c.4.07.55-.17.55-.38v-1.34c-2.23.48-2.7-1.07-2.7-1.07-.36-.93-.89-1.17-.89-1.17-.73-.5.05-.49.05-.49.8.06 1.23.83 1.23.83.72 1.22 1.87.87 2.33.66.07-.52.28-.87.51-1.07-1.78-.2-3.64-.89-3.64-3.95 0-.87.31-1.59.82-2.15-.08-.2-.36-1.02.08-2.12 0 0 .67-.21 2.2.82a7.6 7.6 0 0 1 4 0c1.53-1.03 2.2-.82 2.2-.82.44 1.1.16 1.92.08 2.12.51.56.82 1.28.82 2.15 0 3.07-1.87 3.75-3.65 3.95.29.25.54.73.54 1.48v2.19c0 .21.15.46.55.38A8 8 0 0 0 8 0z"
        />
      </svg>
    );
  }
  return (
    <svg {...common} viewBox="0 0 18 18">
      <path fill="currentColor" d="M9 1.5C4.58 1.5 1 4.3 1 7.75c0 2.2 1.47 4.14 3.68 5.25l-.94 3.44c-.08.3.26.54.52.37l4.1-2.71c.21.02.42.03.64.03 4.42 0 8-2.8 8-6.38S13.42 1.5 9 1.5z" />
    </svg>
  );
}

/**
 * "Continue with …" buttons for every configured provider (none configured → renders nothing).
 * Plain links: the OAuth start route sets the state cookie and redirects to the provider.
 */
export function SocialButtons({ d, locale, plan }: { d: Dict; locale: Locale; plan: string | null }) {
  const providers = configuredProviders(process.env, locale);
  if (providers.length === 0) return null;
  return (
    <>
      <div className="social" data-testid="social-buttons">
        {providers.map((p) => (
          <a key={p} href={`/api/auth/oauth/${p}${plan ? `?plan=${plan}` : ''}`} className={`btn-social btn-${p}`} data-provider={p} rel="nofollow">
            <Mark provider={p} />
            <span>{d.auth.continueWith.replace('{provider}', p === 'kakao' ? d.auth.kakaoName : BRAND[p])}</span>
          </a>
        ))}
      </div>
      <p className="divider">
        <span>{d.auth.orEmail}</span>
      </p>
    </>
  );
}
