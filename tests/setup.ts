import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

// Every test file gets its own throwaway upload directory and a deterministic environment.
process.env.UPLOAD_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'doccollect-test-'));
process.env.APP_URL = 'https://doccollect.test';
process.env.APP_SECRET = 'test-secret-test-secret-test-secret-0123456789';
process.env.EMAIL_DRIVER = 'log';
process.env.ALLOW_SIGNUP = 'true';
for (const k of ['BILLING_PROVIDER', 'CREEM_API_KEY', 'CREEM_WEBHOOK_SECRET', 'CREEM_PRODUCT_PRO', 'CREEM_PRODUCT_AGENCY', 'CREEM_API_BASE', 'BILLING_PORTAL_URL', 'CRON_SECRET', 'GOOGLE_CLIENT_ID', 'GOOGLE_CLIENT_SECRET', 'MICROSOFT_CLIENT_ID', 'MICROSOFT_CLIENT_SECRET', 'MICROSOFT_TENANT_ID', 'GITHUB_CLIENT_ID', 'GITHUB_CLIENT_SECRET', 'KAKAO_CLIENT_ID', 'KAKAO_CLIENT_SECRET']) {
  delete process.env[k];
}
