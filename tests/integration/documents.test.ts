import fs from 'node:fs';
import path from 'node:path';
import { beforeEach, describe, expect, it } from 'vitest';
import type { Db } from '@/lib/db';
import { listAudit } from '@/lib/audit';
import { approveItem, rejectItem } from '@/lib/services/review';
import { archiveRequest, getRequestDetail, regenerateLink, resolvePortal } from '@/lib/services/requests';
import { getFileForWorkspace, submitUpload, type UploadInput } from '@/lib/services/uploads';
import { sha256Hex } from '@/lib/tokens';
import { count, EXE, expectCode, itemNamed, JPG, makeScenario, makeTenant, PDF, PNG, testDb, type Scenario, fileOf } from '../helpers';

const NOW = Date.UTC(2026, 11, 25, 12);
const MB = 1024 * 1024;

let db: Db;
let s: Scenario;
beforeEach(async () => {
  db = testDb();
  s = await makeScenario(db);
});

function upload(part: string, patch: Partial<UploadInput> = {}, scenario: Scenario = s) {
  return submitUpload(db, { token: scenario.token, itemId: itemNamed(scenario.items, part).id, filename: 'doc.pdf', bytes: PDF, expiresOn: '', ip: '198.51.100.20', now: NOW, ...patch });
}

const item = (part: string, scenario: Scenario = s) => itemNamed(getRequestDetail(db, scenario.workspace.id, scenario.requestId)!.items, part);
const bigPdf = (bytes: number) => Buffer.concat([PDF, Buffer.alloc(bytes - PDF.length)]);

describe('recipient upload', () => {
  it('stores the file, moves the item to Uploaded and records who/when/where', async () => {
    const file = upload('W-8BEN', { filename: 'C:\\fakepath\\w8ben.pdf' });
    expect(file).toMatchObject({ original_name: 'w8ben.pdf', mime: 'application/pdf', size: PDF.length, sha256: sha256Hex(PDF) });
    expect(item('W-8BEN')).toMatchObject({ status: 'uploaded', current_file_id: file.id, uploaded_at: NOW, expires_on: null });
    expect(fs.readFileSync(path.join(process.env.UPLOAD_DIR!, file.storage_key)).equals(PDF)).toBe(true);
    expect(listAudit(db, s.workspace.id)[0]).toMatchObject({ action: 'document.uploaded', actor_type: 'recipient', ip: '198.51.100.20' });
    expect(listAudit(db, s.workspace.id)[0]!.actor_label).toContain('vendor1@example.org');
  });

  it('notifies the workspace owner by email', async () => {
    upload('W-8BEN');
    const mail = db.prepare(`SELECT to_email, body FROM email_outbox WHERE template = 'document_uploaded'`).get() as { to_email: string; body: string };
    expect(mail.to_email).toBe(s.user.email);
    expect(mail.body).toContain(`/dashboard/requests/${s.requestId}`);
  });

  it.each([
    ['PNG', PNG, 'image/png'],
    ['JPG', JPG, 'image/jpeg'],
  ])('accepts %s by content, whatever the filename claims', (_l, bytes, mime) => {
    expect(upload('W-8BEN', { bytes, filename: 'scan.pdf' }).mime).toBe(mime);
  });

  it.each([
    ['an executable renamed to .pdf', EXE],
    ['HTML', Buffer.from('<html><script>alert(1)</script>')],
    ['a zip archive', Buffer.from([0x50, 0x4b, 0x03, 0x04, 1, 2, 3, 4])],
  ])('rejects %s (magic-byte check)', async (_l, bytes) => {
    await expectCode(() => upload('W-8BEN', { bytes, filename: 'invoice.pdf' }), 'file_type_invalid');
    expect(item('W-8BEN').status).toBe('pending');
    expect(count(db, 'files')).toBe(0);
  });

  it('rejects an empty file', async () => {
    await expectCode(() => upload('W-8BEN', { bytes: new Uint8Array() }), 'file_missing');
  });

  it('enforces 10 MB on Free', async () => {
    expect(upload('W-8BEN', { bytes: bigPdf(10 * MB) }).size).toBe(10 * MB);
    await expectCode(() => upload('Bank', { bytes: bigPdf(10 * MB + 1) }), 'file_too_large');
  });

  it('enforces 25 MB on paid plans', async () => {
    const pro = await makeScenario(db, { plan: 'pro' });
    expect(upload('W-8BEN', { bytes: bigPdf(25 * MB) }, pro).size).toBe(25 * MB);
    await expectCode(() => upload('Bank', { bytes: bigPdf(25 * MB + 1) }, pro), 'file_too_large');
  });

  it('requires an expiry date where the template demands one', async () => {
    await expectCode(() => upload('Business License'), 'expiry_required');
    upload('Business License', { expiresOn: '2027-06-30' });
    expect(item('Business License')).toMatchObject({ status: 'uploaded', expires_on: '2027-06-30' });
  });

  it('accepts an optional expiry date and validates it', async () => {
    await expectCode(() => upload('W-8BEN', { expiresOn: '2026-02-30' }), 'expiry_invalid');
    await expectCode(() => upload('W-8BEN', { expiresOn: '31/12/2027' }), 'expiry_invalid');
    await expectCode(() => upload('W-8BEN', { expiresOn: '2026-12-24' }), 'expiry_past');
    upload('W-8BEN', { expiresOn: '2026-12-25' });
    expect(item('W-8BEN').expires_on).toBe('2026-12-25');
  });

  it('refuses invalid, revoked and archived links', async () => {
    await expectCode(() => upload('W-8BEN', { token: 'garbage' }), 'link_invalid');
    regenerateLink(db, s.workspace.id, s.actor, s.requestId);
    await expectCode(() => upload('W-8BEN'), 'link_invalid');
    const other = await makeScenario(db);
    archiveRequest(db, other.workspace.id, other.actor, other.requestId);
    await expectCode(() => upload('W-8BEN', {}, other), 'link_invalid');
    expect(count(db, 'files')).toBe(0);
  });

  it('cannot target a document of another request with its own valid link', async () => {
    const other = await makeScenario(db);
    await expectCode(() => upload('W-8BEN', { itemId: itemNamed(other.items, 'W-8BEN').id }), 'not_found');
    expect(item('W-8BEN', other).status).toBe('pending');
  });

  it('replacing a file before review discards the superseded one (bounded disk use)', async () => {
    const first = upload('W-8BEN');
    const second = upload('W-8BEN', { bytes: PNG, filename: 'v2.png' });
    expect(item('W-8BEN').current_file_id).toBe(second.id);
    expect(count(db, 'files', 'request_item_id = ?', itemNamed(s.items, 'W-8BEN').id)).toBe(1);
    expect(getFileForWorkspace(db, s.workspace.id, first.id)).toBeNull();
    expect(fs.existsSync(path.join(process.env.UPLOAD_DIR!, first.storage_key))).toBe(false);
    expect(getFileForWorkspace(db, s.workspace.id, second.id)!.bytes.equals(PNG)).toBe(true);
  });

  it('keeps files that were reviewed, as evidence for the audit trail', async () => {
    const id = itemNamed(s.items, 'W-8BEN').id;
    const rejected = upload('W-8BEN');
    rejectItem(db, s.workspace, s.actor, id, 'Blurry', fileOf(db, id));
    const corrected = upload('W-8BEN', { filename: 'clear.pdf' });
    expect(count(db, 'files', 'request_item_id = ?', id)).toBe(2);
    expect(getFileForWorkspace(db, s.workspace.id, rejected.id)).not.toBeNull();
    expect(item('W-8BEN').current_file_id).toBe(corrected.id);
  });
});

describe('review', () => {
  it('approves an uploaded document in one step', async () => {
    upload('W-8BEN');
    expect(approveItem(db, s.workspace.id, s.actor, itemNamed(s.items, 'W-8BEN').id, fileOf(db, itemNamed(s.items, 'W-8BEN').id))).toBe(s.requestId);
    expect(item('W-8BEN')).toMatchObject({ status: 'approved', reviewed_by: s.user.id });
    expect(listAudit(db, s.workspace.id)[0]).toMatchObject({ action: 'document.approved', actor_type: 'user', actor_label: s.user.email });
  });

  it('only approves documents that are awaiting review', async () => {
    const id = itemNamed(s.items, 'W-8BEN').id;
    await expectCode(() => approveItem(db, s.workspace.id, s.actor, id, fileOf(db, id)), 'invalid_state');
    upload('W-8BEN');
    approveItem(db, s.workspace.id, s.actor, id, fileOf(db, id));
    await expectCode(() => approveItem(db, s.workspace.id, s.actor, id, fileOf(db, id)), 'invalid_state');
  });

  it('rejects with a mandatory reason, shown to the recipient and emailed', async () => {
    const id = itemNamed(s.items, 'W-8BEN').id;
    upload('W-8BEN');
    await expectCode(() => rejectItem(db, s.workspace, s.actor, id, '   ', fileOf(db, id)), 'reason_required');
    await expectCode(() => rejectItem(db, s.workspace, s.actor, id, 'x'.repeat(501), fileOf(db, id)), 'invalid_input');
    rejectItem(db, s.workspace, s.actor, id, 'Signature page is missing', fileOf(db, id));
    expect(resolvePortal(db, s.token)!.items.find((i) => i.id === id)).toMatchObject({ status: 'rejected', reject_reason: 'Signature page is missing' });
    const mail = db.prepare(`SELECT to_email, body FROM email_outbox WHERE template = 'document_rejected'`).get() as { to_email: string; body: string };
    expect(mail.to_email).toBe('vendor1@example.org');
    expect(mail.body).toContain('Signature page is missing');
    expect(listAudit(db, s.workspace.id)[0]!.detail).toContain('Signature page is missing');
  });

  it('cannot reject a document that was never uploaded', async () => {
    await expectCode(() => rejectItem(db, s.workspace, s.actor, itemNamed(s.items, 'W-8BEN').id, 'no file', fileOf(db, itemNamed(s.items, 'W-8BEN').id)), 'invalid_state');
  });

  it('re-upload after rejection clears the reason and returns to review', async () => {
    const id = itemNamed(s.items, 'W-8BEN').id;
    upload('W-8BEN');
    rejectItem(db, s.workspace, s.actor, id, 'Blurry', fileOf(db, id));
    upload('W-8BEN', { filename: 'clear.pdf' });
    expect(item('W-8BEN')).toMatchObject({ status: 'uploaded', reject_reason: null, reviewed_at: null, reviewed_by: null });
  });

  it('locks an approved, unexpired document against replacement', async () => {
    upload('Business License', { expiresOn: '2028-01-01' });
    approveItem(db, s.workspace.id, s.actor, itemNamed(s.items, 'Business License').id, fileOf(db, itemNamed(s.items, 'Business License').id));
    await expectCode(() => upload('Business License', { expiresOn: '2029-01-01' }), 'item_locked');
  });

  it('reopens an approved document for renewal once it is expiring or expired', async () => {
    const id = itemNamed(s.items, 'Business License').id;
    upload('Business License', { expiresOn: '2027-01-10' });
    approveItem(db, s.workspace.id, s.actor, id, fileOf(db, id));
    upload('Business License', { expiresOn: '2028-01-10' }); // 16 days left → expiring soon → renewable
    expect(item('Business License')).toMatchObject({ status: 'uploaded', expires_on: '2028-01-10' });
    approveItem(db, s.workspace.id, s.actor, id, fileOf(db, id));
    upload('Business License', { expiresOn: '2030-01-01', now: Date.UTC(2028, 5, 1) }); // expired by then
    expect(item('Business License').status).toBe('uploaded');
  });

  it('can revoke an earlier approval by rejecting it', async () => {
    const id = itemNamed(s.items, 'W-8BEN').id;
    upload('W-8BEN');
    approveItem(db, s.workspace.id, s.actor, id, fileOf(db, id));
    rejectItem(db, s.workspace, s.actor, id, 'Wrong tax year', fileOf(db, id));
    expect(item('W-8BEN').status).toBe('rejected');
  });
});

describe('review is bound to the file the reviewer saw', () => {
  it('refuses to approve when the recipient replaced the file after the page was opened', async () => {
    const id = itemNamed(s.items, 'W-8BEN').id;
    const seen = upload('W-8BEN', { filename: 'a.pdf' }).id; // reviewer opens the dashboard and inspects file A
    const replacement = upload('W-8BEN', { filename: 'b.pdf' }); // recipient swaps in file B
    await expectCode(() => approveItem(db, s.workspace.id, s.actor, id, seen), 'stale_review');
    expect(item('W-8BEN')).toMatchObject({ status: 'uploaded', current_file_id: replacement.id, reviewed_by: null });
    expect(listAudit(db, s.workspace.id).some((a) => a.action === 'document.approved')).toBe(false);
    approveItem(db, s.workspace.id, s.actor, id, replacement.id);
    expect(item('W-8BEN').status).toBe('approved');
  });

  it('refuses a stale rejection too, and sends no email for it', async () => {
    const id = itemNamed(s.items, 'W-8BEN').id;
    const seen = upload('W-8BEN').id;
    upload('W-8BEN', { filename: 'fixed.pdf' });
    await expectCode(() => rejectItem(db, s.workspace, s.actor, id, 'Blurry', seen), 'stale_review');
    expect(item('W-8BEN')).toMatchObject({ status: 'uploaded', reject_reason: null });
    expect(count(db, 'email_outbox', `template = 'document_rejected'`)).toBe(0);
  });

  it.each(['', 'not-a-file-id'])('requires the reviewed file id (%j is refused)', async (fileId) => {
    upload('W-8BEN');
    await expectCode(() => approveItem(db, s.workspace.id, s.actor, itemNamed(s.items, 'W-8BEN').id, fileId), 'stale_review');
  });

  it('freezes documents of an archived request', async () => {
    const id = itemNamed(s.items, 'W-8BEN').id;
    const fileId = upload('W-8BEN').id;
    archiveRequest(db, s.workspace.id, s.actor, s.requestId);
    await expectCode(() => approveItem(db, s.workspace.id, s.actor, id, fileId), 'invalid_state');
    await expectCode(() => rejectItem(db, s.workspace, s.actor, id, 'Too late', fileId), 'invalid_state');
    expect(item('W-8BEN').status).toBe('uploaded');
    expect(count(db, 'email_outbox', `template = 'document_rejected'`)).toBe(0);
  });
});

describe('tenant isolation of documents', () => {
  it('hides files and blocks review across workspaces', async () => {
    const intruder = await makeTenant(db);
    const file = upload('W-8BEN');
    const id = itemNamed(s.items, 'W-8BEN').id;
    expect(getFileForWorkspace(db, intruder.workspace.id, file.id)).toBeNull();
    expect(getFileForWorkspace(db, s.workspace.id, file.id)!.bytes.equals(PDF)).toBe(true);
    await expectCode(() => approveItem(db, intruder.workspace.id, intruder.actor, id, fileOf(db, id)), 'not_found');
    await expectCode(() => rejectItem(db, intruder.workspace, intruder.actor, id, 'nope', fileOf(db, id)), 'not_found');
    expect(item('W-8BEN').status).toBe('uploaded');
    expect(listAudit(db, intruder.workspace.id).some((a) => a.action.startsWith('document.'))).toBe(false);
  });

  it('keeps the audit trail in upload → reject → upload → approve order', async () => {
    const id = itemNamed(s.items, 'W-8BEN').id;
    upload('W-8BEN');
    rejectItem(db, s.workspace, s.actor, id, 'Blurry', fileOf(db, id));
    upload('W-8BEN');
    approveItem(db, s.workspace.id, s.actor, id, fileOf(db, id));
    const actions = listAudit(db, s.workspace.id)
      .filter((a) => a.action.startsWith('document.'))
      .map((a) => a.action)
      .reverse();
    expect(actions).toEqual(['document.uploaded', 'document.rejected', 'document.uploaded', 'document.approved']);
  });
});
