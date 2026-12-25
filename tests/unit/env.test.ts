import { describe, expect, it } from 'vitest';
import { allowSignup, billingProvider, getAppUrl, normalizeOrigin, validateEnv } from '@/lib/env';

const GOOD = {
  NODE_ENV: 'production',
  APP_URL: 'https://doccollect.aiautodeck.com',
  APP_SECRET: 'x'.repeat(48),
  DATABASE_URL: 'file:./.data/doccollect.db',
  STORAGE_DRIVER: 'local',
  UPLOAD_DIR: './.data/uploads',
  BILLING_PROVIDER: 'creem',
  CREEM_API_KEY: 'creem_live_abc',
  CREEM_WEBHOOK_SECRET: 'whsec_abc',
  CREEM_PRODUCT_PRO: 'prod_pro',
  CREEM_PRODUCT_AGENCY: 'prod_biz',
  BILLING_PORTAL_URL: 'https://www.creem.io/my-orders/login',
  EMAIL_DRIVER: 'resend',
  RESEND_API_KEY: 're_x',
  EMAIL_FROM: 'DocCollect <no-reply@example.com>',
  CRON_SECRET: 'cron',
};

describe('normalizeOrigin', () => {
  it.each([
    ['https://doccollect.aiautodeck.com', 'https://doccollect.aiautodeck.com'],
    ['https://doccollect.aiautodeck.com/', 'https://doccollect.aiautodeck.com'],
    ['https://doccollect.aiautodeck.com/dashboard?x=1#y', 'https://doccollect.aiautodeck.com'],
    ['  https://Example.COM:8443/path  ', 'https://example.com:8443'],
    ['doccollect.aiautodeck.com', 'https://doccollect.aiautodeck.com'],
    ['http://localhost:3000/', 'http://localhost:3000'],
  ])('reduces %s to its origin', (input, expected) => {
    expect(normalizeOrigin(input)).toBe(expected);
  });

  it.each([[''], ['   '], [undefined], [null], ['ftp://example.com'], ['javascript://alert(1)'], ['https://']])('rejects %s', (input) => {
    expect(normalizeOrigin(input)).toBeNull();
  });
});

describe('getAppUrl', () => {
  it('uses the normalized APP_URL', () => {
    expect(getAppUrl({ APP_URL: 'https://doccollect.aiautodeck.com/some/path/' })).toBe('https://doccollect.aiautodeck.com');
  });
  it('falls back to localhost when APP_URL is missing or invalid', () => {
    expect(getAppUrl({})).toBe('http://localhost:3000');
    expect(getAppUrl({ APP_URL: 'ftp://nope' })).toBe('http://localhost:3000');
  });
});

describe('allowSignup', () => {
  it('is open by default', () => expect(allowSignup({})).toBe(true));
  it.each(['false', 'FALSE', '0', 'no', 'off', ' false '])('is closed for %s', (v) => expect(allowSignup({ ALLOW_SIGNUP: v })).toBe(false));
  it.each(['true', '1', 'yes', 'garbage'])('stays open for %s', (v) => expect(allowSignup({ ALLOW_SIGNUP: v })).toBe(true));
});

describe('billingProvider', () => {
  it('recognises creem case-insensitively and nothing else', () => {
    expect(billingProvider({ BILLING_PROVIDER: 'Creem' })).toBe('creem');
    expect(billingProvider({ BILLING_PROVIDER: 'stripe' })).toBeNull();
    expect(billingProvider({})).toBeNull();
  });
});

describe('validateEnv', () => {
  it('returns no warnings for a complete production configuration', () => {
    expect(validateEnv(GOOD)).toEqual([]);
  });

  it('never throws on an empty environment and flags the essentials', () => {
    const w = validateEnv({}).join('\n');
    expect(w).toMatch(/APP_URL is not set/);
    expect(w).toMatch(/APP_SECRET is not set/);
    expect(w).toMatch(/BILLING_PROVIDER is not set/);
  });

  it('warns when APP_URL had to be normalized', () => {
    expect(validateEnv({ ...GOOD, APP_URL: 'https://doccollect.aiautodeck.com/' }).join('\n')).toMatch(/normalized to origin/);
  });

  it('warns about a non-https APP_URL in production', () => {
    expect(validateEnv({ ...GOOD, APP_URL: 'http://doccollect.aiautodeck.com' }).join('\n')).toMatch(/not https/);
  });

  it('warns about an invalid APP_URL', () => {
    expect(validateEnv({ ...GOOD, APP_URL: 'ftp://x' }).join('\n')).toMatch(/not a valid http\(s\) URL/);
  });

  it('warns about a short APP_SECRET', () => {
    expect(validateEnv({ ...GOOD, APP_SECRET: 'short' }).join('\n')).toMatch(/shorter than 32/);
  });

  it.each(['CREEM_API_KEY', 'CREEM_WEBHOOK_SECRET', 'CREEM_PRODUCT_PRO', 'CREEM_PRODUCT_AGENCY', 'BILLING_PORTAL_URL'])('warns when %s is missing for creem billing', (key) => {
    expect(validateEnv({ ...GOOD, [key]: undefined }).join('\n')).toContain(key);
  });

  it('warns about a test-mode Creem key in production', () => {
    expect(validateEnv({ ...GOOD, CREEM_API_KEY: 'creem_test_abc' }).join('\n')).toMatch(/test-mode key/);
  });

  it('warns when both products share one id', () => {
    expect(validateEnv({ ...GOOD, CREEM_PRODUCT_AGENCY: 'prod_pro' }).join('\n')).toMatch(/identical/);
  });

  it('warns about unsupported billing, storage and email drivers', () => {
    const w = validateEnv({ ...GOOD, BILLING_PROVIDER: 'stripe', STORAGE_DRIVER: 's3', EMAIL_DRIVER: 'smtp' }).join('\n');
    expect(w).toMatch(/BILLING_PROVIDER "stripe" is not supported/);
    expect(w).toMatch(/STORAGE_DRIVER "s3" is not supported/);
    expect(w).toMatch(/EMAIL_DRIVER "smtp" is not supported/);
  });

  it('warns about a non-file DATABASE_URL', () => {
    expect(validateEnv({ ...GOOD, DATABASE_URL: 'postgres://x' }).join('\n')).toMatch(/file: scheme/);
  });
});
