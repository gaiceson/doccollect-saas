import { describe, expect, it } from 'vitest';
import { csvCell, toCsv } from '@/lib/csv';
import { detectFileType, sanitizeFilename } from '@/lib/files/magic';
import { attachment, parseFormData, readBodyCapped, seeOther } from '@/lib/http';
import { effectivePlan, isPaidPlan, isPlan, limitsFor, PLAN_LIMITS, PLAN_PRICES_USD } from '@/lib/plans';
import { addDays, canUpload, daysUntil, displayStatus, isValidDate, todayIso } from '@/lib/status';
import { EXE, JPG, PDF, PNG } from '../helpers';

const MB = 1024 * 1024;

describe('detectFileType (magic bytes)', () => {
  it('recognises PDF, JPEG and PNG by content', () => {
    expect(detectFileType(PDF)).toBe('application/pdf');
    expect(detectFileType(JPG)).toBe('image/jpeg');
    expect(detectFileType(PNG)).toBe('image/png');
  });

  it.each([
    ['windows executable', EXE],
    ['zip / docx', Buffer.from([0x50, 0x4b, 0x03, 0x04, 0, 0, 0, 0])],
    ['html', Buffer.from('<html><script>alert(1)</script></html>')],
    ['svg', Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"/>')],
    ['gif', Buffer.from('GIF89a')],
    ['empty', Buffer.alloc(0)],
    ['truncated png signature', Buffer.from([0x89, 0x50, 0x4e])],
    ['pdf marker not at offset 0', Buffer.from(' %PDF-1.4')],
  ])('rejects %s', (_label, bytes) => {
    expect(detectFileType(bytes)).toBeNull();
  });
});

describe('sanitizeFilename', () => {
  it('strips directories and dangerous characters', () => {
    expect(sanitizeFilename('..\\..\\windows\\system32\\evil.pdf', 'application/pdf')).toBe('evil.pdf');
    expect(sanitizeFilename('/etc/passwd', 'application/pdf')).toBe('passwd');
    expect(sanitizeFilename('a<b>:"c|d?e*.png', 'image/png')).toBe('abcde.png');
  });
  it('keeps unicode names', () => {
    expect(sanitizeFilename('사업자등록증.pdf', 'application/pdf')).toBe('사업자등록증.pdf');
  });
  it('falls back to a generic name and caps the length', () => {
    expect(sanitizeFilename('', 'image/jpeg')).toBe('document.jpg');
    expect(sanitizeFilename('x'.repeat(500), 'application/pdf')).toHaveLength(120);
  });
});

describe('dates and display status', () => {
  it.each(['2026-12-25', '2028-02-29'])('accepts valid date %s', (d) => expect(isValidDate(d)).toBe(true));
  it.each(['2026-02-30', '2027-02-29', '2026-13-01', '26-12-25', '2026/12/25', '2026-12-25T00:00', '', 'tomorrow'])('rejects invalid date %j', (d) => expect(isValidDate(d)).toBe(false));

  it('computes day differences and offsets across month and year ends', () => {
    expect(daysUntil('2027-01-01', '2026-12-25')).toBe(7);
    expect(daysUntil('2026-12-24', '2026-12-25')).toBe(-1);
    expect(addDays('2026-12-25', 30)).toBe('2027-01-24');
    expect(addDays('2026-03-01', -1)).toBe('2026-02-28');
    expect(todayIso(Date.UTC(2026, 11, 25, 23, 59))).toBe('2026-12-25');
  });

  const today = '2026-12-25';
  it.each([
    ['pending', null, 'pending'],
    ['uploaded', '2026-12-26', 'uploaded'],
    ['rejected', '2020-01-01', 'rejected'],
    ['approved', null, 'approved'],
    ['approved', '2027-01-25', 'approved'], // 31 days
    ['approved', '2027-01-24', 'expiring_soon'], // exactly 30 days
    ['approved', '2026-12-25', 'expiring_soon'], // expires today, still valid
    ['approved', '2026-12-24', 'expired'],
  ] as const)('%s with expiry %s displays as %s', (status, expires_on, expected) => {
    expect(displayStatus({ status, expires_on }, today)).toBe(expected);
  });

  it('locks valid approved documents but reopens expiring and expired ones', () => {
    expect(canUpload({ status: 'approved', expires_on: '2028-01-01' }, today)).toBe(false);
    expect(canUpload({ status: 'approved', expires_on: null }, today)).toBe(false);
    expect(canUpload({ status: 'approved', expires_on: '2027-01-01' }, today)).toBe(true);
    expect(canUpload({ status: 'approved', expires_on: '2026-01-01' }, today)).toBe(true);
    for (const status of ['pending', 'uploaded', 'rejected'] as const) expect(canUpload({ status, expires_on: null }, today)).toBe(true);
  });
});

describe('plans', () => {
  it('encodes the published limits', () => {
    expect(PLAN_LIMITS.free).toMatchObject({ activeRequests: 3, recipients: 3, maxFileBytes: 10 * MB, expiryTracking: false, csvExport: false, auditExport: false, whiteLabel: false });
    expect(PLAN_LIMITS.pro).toMatchObject({ activeRequests: 50, maxFileBytes: 25 * MB, expiryTracking: true, csvExport: true, auditExport: false, whiteLabel: false });
    expect(PLAN_LIMITS.business).toMatchObject({ activeRequests: Infinity, recipients: Infinity, auditExport: true, whiteLabel: true });
    expect(PLAN_PRICES_USD).toEqual({ free: 0, pro: 49, business: 99 });
  });

  it('falls back to Free once a cancelled plan passes its paid period', () => {
    expect(effectivePlan({ plan: 'pro', plan_expires_at: null }, 1000)).toBe('pro');
    expect(effectivePlan({ plan: 'pro', plan_expires_at: 2000 }, 1999)).toBe('pro');
    expect(effectivePlan({ plan: 'pro', plan_expires_at: 2000 }, 2000)).toBe('free');
    expect(limitsFor({ plan: 'business', plan_expires_at: 2000 }, 3000)).toBe(PLAN_LIMITS.free);
    expect(effectivePlan({ plan: 'free', plan_expires_at: 1 }, 5)).toBe('free');
  });

  it('validates plan names', () => {
    expect(isPlan('business')).toBe(true);
    expect(isPlan('enterprise')).toBe(false);
    expect(isPaidPlan('free')).toBe(false);
    expect(isPaidPlan('pro')).toBe(true);
  });
});

describe('csv', () => {
  it('quotes commas, quotes and newlines', () => {
    expect(csvCell('plain')).toBe('plain');
    expect(csvCell('a,b')).toBe('"a,b"');
    expect(csvCell('say "hi"')).toBe('"say ""hi"""');
    expect(csvCell('line1\nline2')).toBe('"line1\nline2"');
    expect(csvCell(null)).toBe('');
    expect(csvCell(42)).toBe('42');
  });

  it.each(['=HYPERLINK("http://evil")', '+1+1', '-2+3', '@SUM(A1)', '\tcmd'])('neutralises formula injection in %j', (v) => {
    expect(csvCell(v).replace(/^"/, '').startsWith("'")).toBe(true);
  });

  it('emits a BOM and CRLF rows', () => {
    expect(toCsv(['A', 'B'], [['가', 1]])).toBe('\uFEFFA,B\r\n가,1\r\n');
  });
});

describe('http helpers', () => {
  const post = (body: BodyInit, headers: Record<string, string> = {}) => new Request('http://x/upload', { method: 'POST', body, headers });

  it('reads a body under the cap', async () => {
    expect(Buffer.from((await readBodyCapped(post('hello'), 10))!).toString()).toBe('hello');
  });

  it('refuses early when Content-Length exceeds the cap', async () => {
    expect(await readBodyCapped(post('hi', { 'content-length': '999999' }), 10)).toBeNull();
  });

  it('aborts a streamed body that outgrows the cap', async () => {
    const stream = new ReadableStream<Uint8Array>({
      pull(controller) {
        controller.enqueue(new Uint8Array(1024));
      },
    });
    const req = new Request('http://x/upload', { method: 'POST', body: stream, duplex: 'half' } as RequestInit);
    expect(await readBodyCapped(req, 4096)).toBeNull();
  });

  it('parses multipart bodies and returns null for garbage', async () => {
    const fd = new FormData();
    fd.set('itemId', 'abc');
    fd.set('file', new File([new Uint8Array(PDF)], 'a.pdf'));
    const req = post(fd);
    const body = (await readBodyCapped(req, MB))!;
    const parsed = await parseFormData(body, req.headers.get('content-type'));
    expect(parsed?.get('itemId')).toBe('abc');
    expect((parsed?.get('file') as File).size).toBe(PDF.length);
    expect(await parseFormData(Buffer.from('garbage'), 'multipart/form-data; boundary=x')).toBeNull();
    expect(await parseFormData(Buffer.from('garbage'), null)).toBeNull();
  });

  it('builds relative 303 redirects and RFC 5987 attachment headers', () => {
    const res = seeOther('/r/abc?ok=uploaded');
    expect(res.status).toBe(303);
    expect(res.headers.get('location')).toBe('/r/abc?ok=uploaded');
    expect(attachment('사업자 "등록증".pdf')).toBe(`attachment; filename="___ _____.pdf"; filename*=UTF-8''${encodeURIComponent('사업자 "등록증".pdf')}`);
  });
});
