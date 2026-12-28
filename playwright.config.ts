import { defineConfig, devices } from '@playwright/test';

const PORT = Number(process.env.E2E_PORT ?? 3100);
const baseURL = `http://localhost:${PORT}`;

export default defineConfig({
  testDir: './e2e',
  timeout: 60_000,
  fullyParallel: false,
  workers: 1,
  retries: process.env.CI ? 1 : 0,
  reporter: process.env.CI ? [['list'], ['html', { open: 'never' }]] : 'list',
  use: { baseURL, trace: 'retain-on-failure' },
  projects: [{ name: 'chromium', use: { ...devices['Desktop Chrome'] } }],
  webServer: {
    // Requires `npm run build` first. The script resets an isolated E2E database, then runs `next start`.
    command: 'node scripts/e2e-server.mjs',
    url: `${baseURL}/api/health`,
    reuseExistingServer: false,
    timeout: 120_000,
    env: {
      PORT: String(PORT),
      APP_URL: baseURL,
      APP_SECRET: 'e2e-secret-e2e-secret-e2e-secret-e2e!',
      DATABASE_URL: 'file:./.data/e2e/doccollect.db',
      STORAGE_DRIVER: 'local',
      UPLOAD_DIR: './.data/e2e/uploads',
      ALLOW_SIGNUP: 'true',
      BILLING_PROVIDER: 'creem',
      // Unreachable on purpose: E2E verifies that checkout failures are handled gracefully.
      CREEM_API_KEY: 'creem_test_e2e',
      CREEM_API_BASE: 'http://127.0.0.1:9',
      CREEM_WEBHOOK_SECRET: 'whsec_e2e_secret',
      CREEM_PRODUCT_PRO: 'prod_e2e_pro',
      CREEM_PRODUCT_AGENCY: 'prod_e2e_business',
      BILLING_PORTAL_URL: 'https://www.creem.io/my-orders/login',
      EMAIL_DRIVER: 'log',
      // Placeholder credentials: enough to render the social buttons and exercise the redirect + state check.
      GOOGLE_CLIENT_ID: 'e2e-google-id',
      GOOGLE_CLIENT_SECRET: 'e2e-google-secret',
      MICROSOFT_CLIENT_ID: 'e2e-microsoft-id',
      MICROSOFT_CLIENT_SECRET: 'e2e-microsoft-secret',
      GITHUB_CLIENT_ID: 'e2e-github-id',
      GITHUB_CLIENT_SECRET: 'e2e-github-secret',
      KAKAO_CLIENT_ID: 'e2e-kakao-id',
      KAKAO_CLIENT_SECRET: 'e2e-kakao-secret',
    },
  },
});
