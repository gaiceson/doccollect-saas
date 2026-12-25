import { describe, expect, it } from 'vitest';
import { ERROR_CODES, isErrorCode } from '@/lib/errors';
import { renderEmail, type EmailTemplate, type EmailVars } from '@/lib/email/templates';
import { DEFAULT_LOCALE, formatBytes, formatDateTime, getDict, isLocale, safeNextPath } from '@/lib/i18n';
import { en } from '@/lib/i18n/en';
import { ko } from '@/lib/i18n/ko';
import { BUSINESS, getLegal, type LegalDoc } from '@/lib/i18n/legal';
import { DEFAULT_TEMPLATES } from '@/lib/services/templates';

/** Flattens a dictionary to `path → leaf type`, so structure can be compared across languages. */
function shape(value: unknown, prefix = ''): Record<string, string> {
  if (Array.isArray(value)) return Object.assign({ [`${prefix}.length`]: String(value.length) }, ...value.map((v, i) => shape(v, `${prefix}[${i}]`)));
  if (value && typeof value === 'object') return Object.assign({}, ...Object.entries(value).map(([k, v]) => shape(v, prefix ? `${prefix}.${k}` : k)));
  return { [prefix]: typeof value };
}

function leaves(value: unknown): string[] {
  if (typeof value === 'string') return [value];
  if (value && typeof value === 'object') return Object.values(value).flatMap(leaves);
  return [];
}

const DOCS: LegalDoc[] = ['terms', 'privacy', 'refund'];

describe('dictionaries', () => {
  it('defaults to English', () => {
    expect(DEFAULT_LOCALE).toBe('en');
    expect(getDict('en')).toBe(en);
    expect(getDict('ko')).toBe(ko);
  });

  it('Korean mirrors the English structure exactly (keys and list lengths)', () => {
    expect(shape(ko)).toEqual(shape(en));
  });

  it('has no empty strings in either language', () => {
    for (const s of [...leaves(en), ...leaves(ko)]) expect(s.trim().length).toBeGreaterThan(0);
  });

  it('translates every error code in both languages', () => {
    for (const code of ERROR_CODES) {
      expect(en.errors[code]).toBeTruthy();
      expect(ko.errors[code]).toBeTruthy();
      expect(ko.errors[code]).not.toBe(en.errors[code]);
    }
    expect(Object.keys(en.errors).sort()).toEqual([...ERROR_CODES].sort());
  });

  it('actually translates Korean UI text (contains Hangul)', () => {
    const hangul = leaves(ko).filter((s) => /[가-힣]/.test(s)).length;
    expect(hangul / leaves(ko).length).toBeGreaterThan(0.85);
  });

  it('labels all six document statuses', () => {
    expect(Object.keys(en.status).sort()).toEqual(['approved', 'expired', 'expiring_soon', 'pending', 'rejected', 'uploaded']);
    expect(en.status.expiring_soon).toBe('Expiring Soon');
  });
});

describe('locale helpers', () => {
  it('validates locales and error codes', () => {
    expect(isLocale('ko')).toBe(true);
    expect(isLocale('jp')).toBe(false);
    expect(isErrorCode('file_too_large')).toBe(true);
    expect(isErrorCode('toString')).toBe(false);
  });

  it.each(['/dashboard', '/r/abc.def?ok=1', '/'])('keeps same-site path %s', (p) => expect(safeNextPath(p)).toBe(p));
  it.each(['//evil.com', 'https://evil.com', '/\\evil.com', 'javascript:alert(1)', '', null, undefined, '/a\nb'])('replaces unsafe redirect target %j', (p) => expect(safeNextPath(p)).toBe('/'));

  it('formats sizes and timestamps', () => {
    expect(formatBytes(512)).toBe('512 B');
    expect(formatBytes(1536)).toBe('1.5 KB');
    expect(formatBytes(5 * 1024 * 1024)).toBe('5.0 MB');
    expect(formatDateTime(Date.UTC(2026, 11, 25, 9, 5))).toBe('2026-12-25 09:05');
  });
});

describe('legal pages', () => {
  it.each(DOCS)('%s exists in English and Korean with real content', (doc) => {
    const e = getLegal(doc, 'en');
    const k = getLegal(doc, 'ko');
    expect(e.sections.length).toBeGreaterThanOrEqual(5);
    expect(k.sections.length).toBe(e.sections.length);
    expect(k.title).toMatch(/[가-힣]/);
    expect(e.title).not.toMatch(/[가-힣]/);
  });

  it('carries the registered business details', () => {
    expect(BUSINESS).toMatchObject({
      name: '해인링크 (HAEIN LINK)',
      representative: '손동현 (Donghyun Son)',
      regNo: '253-46-00451',
      address: '서울특별시 구로구 가마산로 280, 14층 1404호 (08302)',
      email: 'gaiceson@gmail.com',
    });
  });

  it('states plan prices and the refund window consistently', () => {
    expect(JSON.stringify(getLegal('terms', 'en'))).toMatch(/USD 49.*USD 99/s);
    expect(JSON.stringify(getLegal('terms', 'ko'))).toMatch(/USD 49.*USD 99/s);
    expect(JSON.stringify(getLegal('refund', 'en'))).toMatch(/14 days/);
    expect(JSON.stringify(getLegal('refund', 'ko'))).toMatch(/14일/);
  });
});

describe('default templates', () => {
  it.each(['en', 'ko'] as const)('ships three starter templates in %s', (locale) => {
    const t = DEFAULT_TEMPLATES[locale];
    expect(t).toHaveLength(3);
    for (const tpl of t) {
      expect(tpl.items.length).toBeGreaterThanOrEqual(3);
      expect(tpl.items.some((i) => i.requiresExpiry)).toBe(true);
      expect(tpl.items.some((i) => !i.required)).toBe(true);
    }
    expect(t.map((x) => x.name).join('|')).toMatch(/Vendor Onboarding.*Employee KYC.*Tenant Screening/);
  });
});

describe('email templates', () => {
  const vars: { [K in EmailTemplate]: EmailVars[K] } = {
    request_invite: { workspaceName: 'Haein', contactName: 'Jordan', title: 'Vendor Onboarding', itemCount: 4, link: 'https://x/r/t' },
    document_rejected: { workspaceName: 'Haein', contactName: 'Jordan', documentName: 'Business License', reason: 'Blurry scan', link: 'https://x/r/t' },
    document_uploaded: { recipientCompany: 'Acme', documentName: 'Business License', requestTitle: 'Vendor Onboarding', link: 'https://x/dashboard' },
    expiry_digest: { workspaceName: 'Haein', lines: ['Acme — License: expires in 5 day(s)'], link: 'https://x/dashboard/expiry' },
  };

  it.each(Object.keys(vars) as EmailTemplate[])('%s renders in English and Korean with its link', (template) => {
    const e = renderEmail(template, 'en', vars[template] as never);
    const k = renderEmail(template, 'ko', vars[template] as never);
    expect(e.body).toContain(vars[template].link);
    expect(k.body).toContain(vars[template].link);
    expect(k.subject).toMatch(/[가-힣]/);
    expect(e.subject).not.toMatch(/[가-힣]/);
  });

  it('shows the rejection reason to the recipient', () => {
    expect(renderEmail('document_rejected', 'en', vars.document_rejected).body).toContain('Blurry scan');
    expect(renderEmail('document_rejected', 'ko', vars.document_rejected).body).toContain('Blurry scan');
  });

  it('keeps subjects on one line even with hostile names (header injection)', () => {
    const { subject } = renderEmail('request_invite', 'en', { ...vars.request_invite, title: 'x\r\nBcc: attacker@evil.com' });
    expect(subject).not.toMatch(/[\r\n]/);
  });
});
