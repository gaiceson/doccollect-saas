import type { NextConfig } from 'next';

/** Host of APP_URL, so Server Actions accept the public origin behind Cloudflare Tunnel. */
function appHosts(): string[] {
  try {
    return process.env.APP_URL ? [new URL(process.env.APP_URL).host] : [];
  } catch {
    return [];
  }
}

const securityHeaders = [
  { key: 'X-Content-Type-Options', value: 'nosniff' },
  { key: 'X-Frame-Options', value: 'DENY' },
  { key: 'Referrer-Policy', value: 'strict-origin-when-cross-origin' },
  { key: 'Permissions-Policy', value: 'camera=(), microphone=(), geolocation=()' },
  { key: 'Content-Security-Policy', value: "frame-ancestors 'none'; base-uri 'self'; form-action 'self' https://creem.io https://*.creem.io" },
];

const privateHeaders = [
  { key: 'X-Robots-Tag', value: 'noindex, nofollow' },
  { key: 'Cache-Control', value: 'no-store' },
];

const nextConfig: NextConfig = {
  poweredByHeader: false,
  serverExternalPackages: ['better-sqlite3'],
  experimental: {
    serverActions: { bodySizeLimit: '3mb', allowedOrigins: appHosts() },
  },
  async headers() {
    return [
      { source: '/:path*', headers: securityHeaders },
      // Magic links are bearer capabilities: never leak them via Referer or caches.
      { source: '/r/:path*', headers: [...privateHeaders, { key: 'Referrer-Policy', value: 'no-referrer' }] },
      { source: '/dashboard/:path*', headers: privateHeaders },
    ];
  },
};

export default nextConfig;
