import { beforeEach, describe, expect, it } from 'vitest';
import type { Db } from '@/lib/db';
import { listAudit } from '@/lib/audit';
import { archiveRequest, countActiveRequests, createRequest, createSampleRequest, getRequestDetail, listRequests, portalLink, regenerateLink, resendInvite, resolvePortal } from '@/lib/services/requests';
import { createTemplate, deleteTemplate, listTemplates } from '@/lib/services/templates';
import { listRecipients } from '@/lib/services/recipients';
import { signRequestToken } from '@/lib/tokens';
import { newId } from '@/lib/ids';
import { addRecipient, count, expectCode, makeScenario, makeTenant, setPlan, reload, testDb } from '../helpers';

let db: Db;
beforeEach(() => {
  db = testDb();
});

const firstTemplate = (workspaceId: string) => listTemplates(db, workspaceId)[0]!;

describe('creating a request', () => {
  it('copies the template items and issues a magic link on APP_URL', async () => {
    const s = await makeScenario(db);
    const detail = getRequestDetail(db, s.workspace.id, s.requestId)!;
    expect(detail.request).toMatchObject({ title: 'Vendor Onboarding', status: 'active', token_version: 1 });
    expect(detail.items.map((i) => [i.name, i.status, i.required, i.requires_expiry])).toEqual([
      ['W-8BEN / W-9 Tax Form', 'pending', 1, 0],
      ['Business License', 'pending', 1, 1],
      ['Certificate of Insurance', 'pending', 1, 1],
      ['Bank Account Confirmation', 'pending', 0, 0],
    ]);
    expect(portalLink(db, detail.request)).toMatch(/^https:\/\/doccollect\.test\/r\/[A-Za-z0-9_-]{22}\.[A-Za-z0-9_-]{43}$/);
  });

  it('stores no token material in the database', async () => {
    const s = await makeScenario(db);
    const signature = s.token.split('.')[1]!;
    const dump = JSON.stringify(db.prepare('SELECT * FROM requests').all()) + JSON.stringify(db.prepare('SELECT * FROM audit_logs').all());
    expect(dump).not.toContain(signature);
  });

  it('accepts a custom title', async () => {
    const t = await makeTenant(db);
    const id = createRequest(db, t.workspace, t.actor, { recipientId: addRecipient(db, t), templateId: firstTemplate(t.workspace.id).id, title: '  2027 vendor renewal ' });
    expect(getRequestDetail(db, t.workspace.id, id)!.request.title).toBe('2027 vendor renewal');
  });

  it('emails the invitation in the recipient’s language and audits it', async () => {
    const t = await makeTenant(db);
    const recipientId = addRecipient(db, t, 1, 'ko');
    createRequest(db, t.workspace, t.actor, { recipientId, templateId: firstTemplate(t.workspace.id).id });
    const mail = db.prepare(`SELECT * FROM email_outbox WHERE template = 'request_invite'`).get() as { to_email: string; locale: string; subject: string; body: string; status: string };
    expect(mail).toMatchObject({ to_email: 'vendor1@example.org', locale: 'ko', status: 'logged' });
    expect(mail.subject).toMatch(/서류 4건 제출 요청/);
    expect(mail.body).toMatch(/https:\/\/doccollect\.test\/r\//);
    expect(listAudit(db, t.workspace.id).map((a) => a.action)).toEqual(expect.arrayContaining(['request.created', 'request.invite_sent']));
  });

  it('refuses a template without documents', async () => {
    const t = await makeTenant(db);
    const empty = createTemplate(db, t.workspace.id, t.actor, { name: 'Empty' });
    await expectCode(() => createRequest(db, t.workspace, t.actor, { recipientId: addRecipient(db, t), templateId: empty }), 'template_empty');
  });

  it('refuses recipients or templates that belong to another workspace', async () => {
    const a = await makeTenant(db);
    const b = await makeTenant(db);
    const foreignRecipient = addRecipient(db, b);
    await expectCode(() => createRequest(db, a.workspace, a.actor, { recipientId: foreignRecipient, templateId: firstTemplate(a.workspace.id).id }), 'not_found');
    await expectCode(() => createRequest(db, a.workspace, a.actor, { recipientId: addRecipient(db, a), templateId: firstTemplate(b.workspace.id).id }), 'not_found');
    await expectCode(() => createRequest(db, a.workspace, a.actor, { recipientId: undefined, templateId: null }), 'not_found');
    expect(count(db, 'requests')).toBe(0);
  });
});

describe('onboarding sample request', () => {
  const sample = (t: Awaited<ReturnType<typeof makeTenant>>, locale: 'en' | 'ko' = 'en') =>
    createSampleRequest(db, t.workspace, t.actor, { companyName: 'Sample Company (example)', contactName: t.user.name, email: t.user.email, locale });

  it('creates one example recipient and one request with a working upload link', async () => {
    const t = await makeTenant(db);
    const detail = getRequestDetail(db, t.workspace.id, sample(t))!;
    expect(detail.request).toMatchObject({ status: 'active', title: firstTemplate(t.workspace.id).name });
    expect(detail.items.length).toBe(firstTemplate(t.workspace.id).items.length);
    expect(listRecipients(db, t.workspace.id).map((r) => [r.company_name, r.contact_name, r.email])).toEqual([['Sample Company (example)', t.user.name, t.user.email]]);
    expect(countActiveRequests(db, t.workspace.id)).toBe(1);
    const token = portalLink(db, detail.request).split('/r/')[1]!;
    expect((await resolvePortal(db, token))?.request.id).toBe(detail.request.id);
  });

  it('emails the invitation only to the signed-in user, and audits both steps', async () => {
    const t = await makeTenant(db);
    sample(t, 'ko');
    const mails = db.prepare('SELECT to_email, locale FROM email_outbox WHERE template = ?').all('request_invite');
    expect(mails).toEqual([{ to_email: t.user.email, locale: 'ko' }]);
    expect(listAudit(db, t.workspace.id).map((a) => a.action)).toEqual(expect.arrayContaining(['recipient.created', 'request.created', 'request.invite_sent']));
  });

  it('skips empty templates, and leaves nothing behind when no template is usable', async () => {
    const t = await makeTenant(db);
    const emptyId = createTemplate(db, t.workspace.id, t.actor, { name: 'Empty' });
    expect(getRequestDetail(db, t.workspace.id, sample(t))!.request.template_id).not.toBe(emptyId);

    const u = await makeTenant(db);
    for (const tpl of listTemplates(db, u.workspace.id)) deleteTemplate(db, u.workspace.id, u.actor, tpl.id);
    await expectCode(() => sample(u), 'template_empty');
    createTemplate(db, u.workspace.id, u.actor, { name: 'Empty' });
    await expectCode(() => sample(u), 'template_empty');
    expect(listRecipients(db, u.workspace.id)).toHaveLength(0);
  });

  it('rolls the recipient back when the request cannot be created, and respects plan limits', async () => {
    const t = await makeTenant(db);
    const templateId = firstTemplate(t.workspace.id).id;
    const recipientId = addRecipient(db, t);
    for (let i = 0; i < 3; i++) createRequest(db, t.workspace, t.actor, { recipientId, templateId });
    await expectCode(() => sample(t), 'limit_requests');
    expect(listRecipients(db, t.workspace.id)).toHaveLength(1);

    const full = await makeTenant(db);
    for (let i = 1; i <= 3; i++) addRecipient(db, full, i);
    await expectCode(() => sample(full), 'limit_recipients');
    expect(countActiveRequests(db, full.workspace.id)).toBe(0);
  });

  it('never touches another workspace', async () => {
    const a = await makeTenant(db);
    const b = await makeTenant(db);
    sample(a);
    expect(listRecipients(db, b.workspace.id)).toHaveLength(0);
    expect(listRequests(db, b.workspace.id)).toHaveLength(0);
  });
});

describe('plan limits on active requests', () => {
  it('caps Free at 3 active requests and frees a slot on archive', async () => {
    const t = await makeTenant(db);
    const recipientId = addRecipient(db, t);
    const templateId = firstTemplate(t.workspace.id).id;
    const ids = [1, 2, 3].map(() => createRequest(db, t.workspace, t.actor, { recipientId, templateId }));
    await expectCode(() => createRequest(db, t.workspace, t.actor, { recipientId, templateId }), 'limit_requests');
    archiveRequest(db, t.workspace.id, t.actor, ids[0]!);
    expect(countActiveRequests(db, t.workspace.id)).toBe(2);
    createRequest(db, t.workspace, t.actor, { recipientId, templateId });
    expect(listRequests(db, t.workspace.id)).toHaveLength(4);
  });

  it('allows 50 on Pro and more on Business', async () => {
    const t = await makeTenant(db, { plan: 'pro' });
    const recipientId = addRecipient(db, t);
    const templateId = firstTemplate(t.workspace.id).id;
    for (let i = 0; i < 50; i++) createRequest(db, t.workspace, t.actor, { recipientId, templateId });
    await expectCode(() => createRequest(db, t.workspace, t.actor, { recipientId, templateId }), 'limit_requests');
    setPlan(db, t.workspace.id, 'business');
    createRequest(db, reload(db, t).workspace, t.actor, { recipientId, templateId });
    expect(countActiveRequests(db, t.workspace.id)).toBe(51);
  });
});

describe('listing and tenant isolation', () => {
  it('lists requests with progress counters for the owning workspace only', async () => {
    const a = await makeScenario(db);
    const b = await makeTenant(db);
    expect(listRequests(db, a.workspace.id)).toMatchObject([{ id: a.requestId, company_name: 'Vendor 1 Ltd', total: 4, approved: 0, uploaded: 0, rejected: 0 }]);
    expect(listRequests(db, b.workspace.id)).toEqual([]);
    expect(getRequestDetail(db, b.workspace.id, a.requestId)).toBeNull();
  });

  it('blocks archive / regenerate / resend from another workspace', async () => {
    const a = await makeScenario(db);
    const b = await makeTenant(db);
    await expectCode(() => archiveRequest(db, b.workspace.id, b.actor, a.requestId), 'not_found');
    await expectCode(() => regenerateLink(db, b.workspace.id, b.actor, a.requestId), 'not_found');
    await expectCode(() => resendInvite(db, b.workspace, b.actor, a.requestId), 'not_found');
    expect(resolvePortal(db, a.token)).not.toBeNull();
  });
});

describe('magic link lifecycle', () => {
  it('resolves a valid token to the request, recipient, workspace and items', async () => {
    const s = await makeScenario(db);
    const portal = resolvePortal(db, s.token)!;
    expect(portal.request.id).toBe(s.requestId);
    expect(portal.workspace.id).toBe(s.workspace.id);
    expect(portal.recipient.company_name).toBe('Vendor 1 Ltd');
    expect(portal.items).toHaveLength(4);
  });

  it('rejects forged, malformed and unknown tokens', async () => {
    const s = await makeScenario(db);
    const [id, sig] = s.token.split('.') as [string, string];
    expect(resolvePortal(db, `${id}.${'A'.repeat(43)}`)).toBeNull();
    expect(resolvePortal(db, `${id}.${sig.slice(0, -1)}${sig.endsWith('A') ? 'B' : 'A'}`)).toBeNull();
    expect(resolvePortal(db, signRequestToken('some-other-secret-some-other-secret', id, 1))).toBeNull();
    expect(resolvePortal(db, signRequestToken(process.env.APP_SECRET!, newId(), 1))).toBeNull();
    expect(resolvePortal(db, id)).toBeNull();
    expect(resolvePortal(db, '')).toBeNull();
  });

  it('regenerating the link revokes the old one', async () => {
    const s = await makeScenario(db);
    const fresh = regenerateLink(db, s.workspace.id, s.actor, s.requestId);
    expect(resolvePortal(db, s.token)).toBeNull();
    expect(resolvePortal(db, fresh.split('/r/')[1]!)?.request.token_version).toBe(2);
    expect(listAudit(db, s.workspace.id)[0]!.action).toBe('request.link_regenerated');
  });

  it('archiving disables the link and further link actions', async () => {
    const s = await makeScenario(db);
    archiveRequest(db, s.workspace.id, s.actor, s.requestId);
    expect(resolvePortal(db, s.token)).toBeNull();
    await expectCode(() => archiveRequest(db, s.workspace.id, s.actor, s.requestId), 'invalid_state');
    await expectCode(() => regenerateLink(db, s.workspace.id, s.actor, s.requestId), 'invalid_state');
    await expectCode(() => resendInvite(db, s.workspace, s.actor, s.requestId), 'invalid_state');
  });

  it('resends the invitation with the current link', async () => {
    const s = await makeScenario(db);
    resendInvite(db, s.workspace, s.actor, s.requestId);
    expect(count(db, 'email_outbox', `template = 'request_invite'`)).toBe(2);
  });

  it('caps re-sent invitations per request', async () => {
    const s = await makeScenario(db);
    for (let i = 0; i < 5; i++) resendInvite(db, s.workspace, s.actor, s.requestId);
    await expectCode(() => resendInvite(db, s.workspace, s.actor, s.requestId), 'rate_limited');
    expect(count(db, 'email_outbox', `template = 'request_invite'`)).toBe(6);
  });
});
