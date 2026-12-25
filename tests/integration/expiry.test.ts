import { beforeEach, describe, expect, it } from 'vitest';
import type { Db } from '@/lib/db';
import { getOverview, listReviewQueue } from '@/lib/services/dashboard';
import { expiryCsv, listExpiry, sendExpiryReminders, toExpiryFilter } from '@/lib/services/expiry';
import { archiveRequest } from '@/lib/services/requests';
import { approveItem, rejectItem } from '@/lib/services/review';
import { submitUpload } from '@/lib/services/uploads';
import { count, itemNamed, makeScenario, makeTenant, PDF, setPlan, testDb, type Scenario, fileOf } from '../helpers';

const NOW = Date.UTC(2026, 11, 25, 12);
const TODAY = '2026-12-25';

let db: Db;
beforeEach(() => {
  db = testDb();
});

/** Uploads and approves a document with the given expiry date (bypassing the "not in the past" rule via an earlier clock). */
function approved(s: Scenario, part: string, expiresOn: string) {
  const id = itemNamed(s.items, part).id;
  submitUpload(db, { token: s.token, itemId: id, filename: 'd.pdf', bytes: PDF, expiresOn, now: Date.UTC(2020, 0, 1) });
  approveItem(db, s.workspace.id, s.actor, id, fileOf(db, id));
  return id;
}

async function seeded(plan: 'pro' | 'business' | 'free' = 'pro') {
  const s = await makeScenario(db, { plan });
  approved(s, 'W-8BEN', '2026-12-20'); // expired 5 days ago
  approved(s, 'Business License', '2026-12-30'); // 5 days left
  approved(s, 'Certificate of Insurance', '2027-01-14'); // 20 days left
  approved(s, 'Bank', '2027-06-01'); // far future
  return s;
}

describe('listExpiry', () => {
  it('all = expired + next 30 days, ordered by date', async () => {
    const s = await seeded();
    expect(listExpiry(db, s.workspace.id, 'all', TODAY).map((r) => [r.document, r.days_left])).toEqual([
      ['W-8BEN / W-9 Tax Form', -5],
      ['Business License', 5],
      ['Certificate of Insurance', 20],
    ]);
  });

  it('filters 7 days, 30 days and expired', async () => {
    const s = await seeded();
    expect(listExpiry(db, s.workspace.id, '7', TODAY).map((r) => r.document)).toEqual(['Business License']);
    expect(listExpiry(db, s.workspace.id, '30', TODAY).map((r) => r.document)).toEqual(['Business License', 'Certificate of Insurance']);
    expect(listExpiry(db, s.workspace.id, 'expired', TODAY).map((r) => r.document)).toEqual(['W-8BEN / W-9 Tax Form']);
  });

  it('includes the boundary days (today, +7, +30) and excludes +31', async () => {
    const s = await makeScenario(db, { plan: 'pro' });
    approved(s, 'W-8BEN', TODAY);
    approved(s, 'Business License', '2027-01-01'); // +7
    approved(s, 'Certificate of Insurance', '2027-01-24'); // +30
    approved(s, 'Bank', '2027-01-25'); // +31
    expect(listExpiry(db, s.workspace.id, '7', TODAY)).toHaveLength(2);
    expect(listExpiry(db, s.workspace.id, '30', TODAY)).toHaveLength(3);
    expect(listExpiry(db, s.workspace.id, 'expired', TODAY)).toHaveLength(0);
  });

  it('ignores documents that are not approved, and archived requests', async () => {
    const s = await seeded();
    rejectItem(db, s.workspace, s.actor, itemNamed(s.items, 'Business License').id, 'Outdated', fileOf(db, itemNamed(s.items, 'Business License').id));
    expect(listExpiry(db, s.workspace.id, '7', TODAY)).toEqual([]);
    archiveRequest(db, s.workspace.id, s.actor, s.requestId);
    expect(listExpiry(db, s.workspace.id, 'all', TODAY)).toEqual([]);
  });

  it('never leaks another workspace’s documents', async () => {
    await seeded();
    const other = await makeTenant(db, { plan: 'pro' });
    expect(listExpiry(db, other.workspace.id, 'all', TODAY)).toEqual([]);
  });

  it('normalises unknown filters to "all"', () => {
    expect(toExpiryFilter('7')).toBe('7');
    expect(toExpiryFilter('expired')).toBe('expired');
    expect(toExpiryFilter('1; DROP TABLE')).toBe('all');
    expect(toExpiryFilter(undefined)).toBe('all');
    expect(toExpiryFilter(['7'])).toBe('all');
  });

  it('exports CSV with recipient, document, date and status', async () => {
    const s = await seeded();
    const lines = expiryCsv(listExpiry(db, s.workspace.id, 'all', TODAY)).replace('\uFEFF', '').trim().split('\r\n');
    expect(lines[0]).toBe('Company,Contact,Email,Request,Document,Expires on,Days left,Status');
    expect(lines).toHaveLength(4);
    expect(lines[1]).toBe("Vendor 1 Ltd,Contact 1,vendor1@example.org,Vendor Onboarding,W-8BEN / W-9 Tax Form,2026-12-20,'-5,Expired");
    expect(lines[2]).toContain('Business License,2026-12-30,5,Expiring soon');
  });
});

describe('dashboard overview', () => {
  it('summarises progress, review queue and expiry counts', async () => {
    const s = await makeScenario(db, { plan: 'pro' });
    approved(s, 'W-8BEN', '2026-12-20');
    approved(s, 'Business License', '2026-12-30');
    submitUpload(db, { token: s.token, itemId: itemNamed(s.items, 'Certificate').id, filename: 'coi.pdf', bytes: PDF, expiresOn: '2027-09-01', now: NOW });
    const o = getOverview(db, s.workspace.id, TODAY);
    expect(o).toMatchObject({
      activeRequests: 1,
      recipients: 1,
      items: { total: 4, pending: 1, uploaded: 1, approved: 2, rejected: 0 },
      expired: 1,
      expiringSoon: 1,
      completionPct: 50,
    });
    expect(o.reviewQueue).toMatchObject([{ document: 'Certificate of Insurance', company_name: 'Vendor 1 Ltd', file_name: 'coi.pdf', expires_on: '2027-09-01' }]);
  });

  it('is empty for a new workspace and excludes archived requests', async () => {
    const s = await makeScenario(db);
    expect(getOverview(db, s.workspace.id, TODAY)).toMatchObject({ completionPct: 0, items: { total: 4, pending: 4 } });
    submitUpload(db, { token: s.token, itemId: itemNamed(s.items, 'W-8BEN').id, filename: 'a.pdf', bytes: PDF, expiresOn: '', now: NOW });
    archiveRequest(db, s.workspace.id, s.actor, s.requestId);
    expect(getOverview(db, s.workspace.id, TODAY)).toMatchObject({ activeRequests: 0, items: { total: 0 }, completionPct: 0 });
    expect(listReviewQueue(db, s.workspace.id)).toEqual([]);
  });

  it('scopes every number to the workspace', async () => {
    await seeded();
    const other = await makeTenant(db);
    expect(getOverview(db, other.workspace.id, TODAY)).toMatchObject({ activeRequests: 0, recipients: 0, items: { total: 0 }, expired: 0, expiringSoon: 0, reviewQueue: [] });
  });
});

describe('expiry reminder digest', () => {
  const digests = () => db.prepare(`SELECT to_email, locale, subject, body FROM email_outbox WHERE template = 'expiry_digest'`).all() as { to_email: string; locale: string; subject: string; body: string }[];

  it('emails each threshold crossing exactly once', async () => {
    const s = await seeded();
    expect(sendExpiryReminders(db, NOW)).toEqual({ workspaces: 1, documents: 3 });
    const [mail] = digests();
    expect(mail!.to_email).toBe(s.user.email);
    expect(mail!.body).toMatch(/EXPIRED on 2026-12-20/);
    expect(mail!.body).toMatch(/Business License: expires in 5 day\(s\)/);
    expect(mail!.body).toContain('/dashboard/expiry');
    expect(sendExpiryReminders(db, NOW)).toEqual({ workspaces: 0, documents: 0 });
    expect(digests()).toHaveLength(1);
  });

  it('reminds again when a document moves from the 30-day to the 7-day window', async () => {
    await seeded();
    sendExpiryReminders(db, NOW);
    // 14 days later the insurance certificate (2027-01-14) has 6 days left.
    expect(sendExpiryReminders(db, NOW + 14 * 86_400_000).documents).toBe(2); // insurance → d7, license → expired
    expect(digests()).toHaveLength(2);
  });

  it('skips workspaces without expiry tracking (Free)', async () => {
    const s = await seeded('free');
    expect(sendExpiryReminders(db, NOW)).toEqual({ workspaces: 0, documents: 0 });
    setPlan(db, s.workspace.id, 'pro');
    expect(sendExpiryReminders(db, NOW).documents).toBe(3);
  });

  it('writes the digest in the owner’s language', async () => {
    const s = await makeScenario(db, { plan: 'business', locale: 'ko' });
    approved(s, '사업자등록증', '2026-12-30');
    sendExpiryReminders(db, NOW);
    const [mail] = digests();
    expect(mail!.locale).toBe('ko');
    expect(mail!.body).toMatch(/5일 후 만료/);
    expect(count(db, 'expiry_notifications')).toBe(1);
  });
});
