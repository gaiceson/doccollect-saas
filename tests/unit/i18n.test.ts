import { describe, expect, it } from 'vitest';
import { ERROR_CODES, isErrorCode } from '@/lib/errors';
import { DIGEST_WHEN, renderEmail, type EmailTemplate, type EmailVars, type RenderedEmail } from '@/lib/email/templates';
import { DEFAULT_LOCALE, formatBytes, formatDateTime, getDict, isLocale, LOCALE_COOKIE, LOCALE_NAMES, LOCALES, safeNextPath } from '@/lib/i18n';
import { toLocale } from '@/lib/validate';
import en from '@/locales/en.json';
import ko from '@/locales/ko.json';
import ja from '@/locales/ja.json';
import es from '@/locales/es.json';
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

const FILES = { en, ko, ja, es };
const TRANSLATED = ['ko', 'ja', 'es'] as const;

describe('dictionaries (locales/{en,ko,ja,es}.json)', () => {
  it('supports exactly en, ko, ja and es, defaulting to English', () => {
    expect([...LOCALES]).toEqual(['en', 'ko', 'ja', 'es']);
    expect(DEFAULT_LOCALE).toBe('en');
    expect(Object.keys(FILES)).toEqual([...LOCALES]);
    for (const l of LOCALES) expect(getDict(l)).toBe(FILES[l]);
    expect(LOCALE_NAMES).toEqual({ en: 'English', ko: '한국어', ja: '日本語', es: 'Español' });
  });

  it.each(TRANSLATED)('%s has no missing and no extra keys compared with English', (l) => {
    const base = Object.keys(shape(en));
    const keys = Object.keys(shape(FILES[l]));
    expect(base.filter((k) => !keys.includes(k))).toEqual([]);
    expect(keys.filter((k) => !base.includes(k))).toEqual([]);
  });

  it.each(TRANSLATED)('%s mirrors the English structure exactly (leaf types and list lengths)', (l) => {
    expect(shape(FILES[l])).toEqual(shape(en));
  });

  it.each(LOCALES)('%s has no empty strings', (l) => {
    for (const s of leaves(FILES[l])) expect(s.trim().length).toBeGreaterThan(0);
  });

  it.each(LOCALES)('%s translates every error code', (l) => {
    expect(Object.keys(FILES[l].errors).sort()).toEqual([...ERROR_CODES].sort());
    for (const code of ERROR_CODES) {
      expect(getDict(l).errors[code]).toBeTruthy();
      if (l !== 'en') expect(getDict(l).errors[code]).not.toBe(en.errors[code]);
    }
  });

  it('is really translated: Hangul in ko, kana/kanji in ja, non-English text in es', () => {
    const share = (l: (typeof TRANSLATED)[number], hit: (s: string, i: number) => boolean) => leaves(FILES[l]).filter(hit).length / leaves(FILES[l]).length;
    const english = leaves(en);
    expect(share('ko', (s) => /[가-힣]/.test(s))).toBeGreaterThan(0.85);
    expect(share('ja', (s) => /[\u3040-\u30ff\u4e00-\u9fff]/.test(s))).toBeGreaterThan(0.85);
    expect(share('es', (s, i) => s !== english[i])).toBeGreaterThan(0.85);
    expect(leaves(ja).some((s) => /[가-힣]/.test(s))).toBe(false);
  });

  it('keeps plan names and the product name untranslated', () => {
    for (const l of LOCALES) {
      const d = getDict(l);
      expect([d.pricing.free.name, d.pricing.pro.name, d.pricing.business.name]).toEqual(['Free', 'Pro', 'Business']);
      expect(d.common.appName).toBe('DocCollect');
    }
  });

  it('labels all six document statuses', () => {
    for (const l of LOCALES) expect(Object.keys(FILES[l].status).sort()).toEqual(['approved', 'expired', 'expiring_soon', 'pending', 'rejected', 'uploaded']);
    expect(en.status.expiring_soon).toBe('Expiring Soon');
  });
});

describe('locale helpers', () => {
  it('validates locales and error codes', () => {
    for (const l of ['en', 'ko', 'ja', 'es']) expect(isLocale(l)).toBe(true);
    for (const v of ['jp', 'EN', '', null, undefined, 'toString']) expect(isLocale(v)).toBe(false);
    expect(toLocale('ja')).toBe('ja');
    expect(toLocale('fr')).toBe('en');
    expect(LOCALE_COOKIE).toBe('lang');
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

  it.each(DOCS)('%s keeps the English original for Japanese and Spanish', (doc) => {
    expect(getLegal(doc, 'ja')).toBe(getLegal(doc, 'en'));
    expect(getLegal(doc, 'es')).toBe(getLegal(doc, 'en'));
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
  it.each(['en', 'ko', 'ja', 'es'] as const)('ships three starter templates in %s', (locale) => {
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

  it.each(Object.keys(vars) as EmailTemplate[])('%s renders in all four languages with its link', (template) => {
    const [e, k, j, s] = LOCALES.map((l) => renderEmail(template, l, vars[template] as never)) as [RenderedEmail, RenderedEmail, RenderedEmail, RenderedEmail];
    for (const mail of [e, k, j, s]) expect(mail.body).toContain(vars[template].link);
    expect(k.subject).toMatch(/[가-힣]/);
    expect(j.subject).toMatch(/[\u3040-\u30ff\u4e00-\u9fff]/);
    expect(e.subject).not.toMatch(/[가-힣]/);
    expect(new Set([e.subject, k.subject, j.subject, s.subject]).size).toBe(4);
    expect(new Set([e.body, k.body, j.body, s.body]).size).toBe(4);
  });

  it('describes expiry deadlines in the owner\'s language', () => {
    for (const l of LOCALES) {
      expect(DIGEST_WHEN[l].left(5, '2027-01-01')).toMatch(/5.*2027-01-01/);
      expect(DIGEST_WHEN[l].expired('2026-12-01')).toContain('2026-12-01');
    }
    expect(new Set(LOCALES.map((l) => DIGEST_WHEN[l].left(5, '2027-01-01'))).size).toBe(4);
  });

  it('shows the rejection reason to the recipient', () => {
    expect(renderEmail('document_rejected', 'en', vars.document_rejected).body).toContain('Blurry scan');
    for (const l of LOCALES) expect(renderEmail('document_rejected', l, vars.document_rejected).body).toContain('Blurry scan');
  });

  it('keeps subjects on one line even with hostile names (header injection)', () => {
    const { subject } = renderEmail('request_invite', 'en', { ...vars.request_invite, title: 'x\r\nBcc: attacker@evil.com' });
    expect(subject).not.toMatch(/[\r\n]/);
  });
});

describe('dashboard onboarding copy', () => {
  it('has three titled steps and both action labels in every language', () => {
    for (const l of ['en', 'ko', 'ja', 'es'] as const) {
      const t = getDict(l).dash;
      expect(t.onboardSteps, l).toHaveLength(3);
      for (const s of t.onboardSteps) expect(s.title.length * s.body.length, l).toBeGreaterThan(0);
      for (const k of ['newRequest', 'onboardTitle', 'onboardIntro', 'onboardFirst', 'onboardSample', 'onboardSampleHint', 'sampleCompany'] as const) expect(t[k], `${l}.${k}`).toBeTruthy();
      expect(getDict(l).flash.sample, l).toBeTruthy();
    }
  });

  it('calls the audit menu "Activity" in plain words', () => {
    expect((['en', 'ko', 'ja', 'es'] as const).map((l) => getDict(l).nav.audit)).toEqual(['Activity', '활동 기록', 'アクティビティ', 'Actividad']);
  });
});
