import { beforeEach, describe, expect, it } from 'vitest';
import type { Db } from '@/lib/db';
import { listAudit } from '@/lib/audit';
import { getBranding, readLogo, renameWorkspace, updateBranding } from '@/lib/services/branding';
import { createRecipient, deleteRecipient, getRecipient, listRecipients } from '@/lib/services/recipients';
import { createRequest } from '@/lib/services/requests';
import { addTemplateItem, createTemplate, deleteTemplate, deleteTemplateItem, getTemplate, listTemplates } from '@/lib/services/templates';
import { addRecipient, count, expectCode, makeTenant, PDF, PNG, reload, setPlan, testDb } from '../helpers';

let db: Db;
beforeEach(() => {
  db = testDb();
});

describe('recipients', () => {
  it('creates a recipient with normalized email and an audit entry', async () => {
    const t = await makeTenant(db);
    const id = createRecipient(db, t.workspace, t.actor, { companyName: '  Acme   Supplies ', contactName: 'Jordan Lee', email: ' Jordan@Acme.IO ', locale: 'ko' });
    expect(getRecipient(db, t.workspace.id, id)).toMatchObject({ company_name: 'Acme Supplies', email: 'jordan@acme.io', locale: 'ko' });
    expect(listAudit(db, t.workspace.id)[0]).toMatchObject({ action: 'recipient.created', actor_label: t.actor.label, ip: '203.0.113.7' });
  });

  it.each([
    [{ companyName: '' }, 'name_required'],
    [{ contactName: ' ' }, 'name_required'],
    [{ email: 'nope' }, 'email_invalid'],
    [{ companyName: 'c'.repeat(121) }, 'invalid_input'],
  ] as const)('validates %j → %s', async (patch, code) => {
    const t = await makeTenant(db);
    await expectCode(() => createRecipient(db, t.workspace, t.actor, { companyName: 'Acme', contactName: 'Jo', email: 'jo@acme.io', locale: 'en', ...patch }), code);
  });

  it('caps the Free plan at 3 recipients', async () => {
    const t = await makeTenant(db);
    for (let i = 1; i <= 3; i++) addRecipient(db, t, i);
    await expectCode(() => addRecipient(db, t, 4), 'limit_recipients');
    expect(listRecipients(db, t.workspace.id)).toHaveLength(3);
  });

  it('raises the cap to 50 on Pro and removes it on Business', async () => {
    const pro = await makeTenant(db, { plan: 'pro' });
    for (let i = 1; i <= 50; i++) addRecipient(db, pro, i);
    await expectCode(() => addRecipient(db, pro, 51), 'limit_recipients');
    const biz = await makeTenant(db, { plan: 'business' });
    for (let i = 1; i <= 60; i++) addRecipient(db, biz, i);
    expect(listRecipients(db, biz.workspace.id)).toHaveLength(60);
  });

  it('re-applies the Free cap once a cancelled plan has run out', async () => {
    const t = await makeTenant(db, { plan: 'pro' });
    for (let i = 1; i <= 3; i++) addRecipient(db, t, i);
    db.prepare('UPDATE workspaces SET plan_expires_at = ? WHERE id = ?').run(Date.now() - 1000, t.workspace.id);
    await expectCode(() => addRecipient(db, reload(db, t), 4), 'limit_recipients');
  });

  it('is invisible to other workspaces', async () => {
    const a = await makeTenant(db);
    const b = await makeTenant(db);
    const id = addRecipient(db, a);
    expect(getRecipient(db, b.workspace.id, id)).toBeNull();
    expect(listRecipients(db, b.workspace.id)).toEqual([]);
    await expectCode(() => deleteRecipient(db, b.workspace.id, b.actor, id), 'not_found');
    expect(getRecipient(db, a.workspace.id, id)).not.toBeNull();
  });

  it('can be deleted only while it has no requests', async () => {
    const t = await makeTenant(db);
    const free = addRecipient(db, t, 1);
    const used = addRecipient(db, t, 2);
    createRequest(db, t.workspace, t.actor, { recipientId: used, templateId: listTemplates(db, t.workspace.id)[0]!.id });
    await expectCode(() => deleteRecipient(db, t.workspace.id, t.actor, used), 'recipient_has_requests');
    deleteRecipient(db, t.workspace.id, t.actor, free);
    expect(listRecipients(db, t.workspace.id).map((r) => r.id)).toEqual([used]);
    expect(listRecipients(db, t.workspace.id)[0]!.request_count).toBe(1);
  });
});

describe('templates', () => {
  it('creates a custom template and adds items with required / expiry flags', async () => {
    const t = await makeTenant(db);
    const id = createTemplate(db, t.workspace.id, t.actor, { name: 'Carrier Compliance', description: 'For freight partners' });
    addTemplateItem(db, t.workspace.id, id, { name: 'Operating Authority', required: true, requiresExpiry: true });
    addTemplateItem(db, t.workspace.id, id, { name: 'Safety Rating Letter', required: false, requiresExpiry: false });
    expect(getTemplate(db, t.workspace.id, id)!.items.map((i) => [i.name, i.required, i.requires_expiry, i.sort])).toEqual([
      ['Operating Authority', 1, 1, 0],
      ['Safety Rating Letter', 0, 0, 1],
    ]);
    expect(listTemplates(db, t.workspace.id)).toHaveLength(4);
  });

  it('validates names', async () => {
    const t = await makeTenant(db);
    await expectCode(() => createTemplate(db, t.workspace.id, t.actor, { name: '' }), 'name_required');
    const id = createTemplate(db, t.workspace.id, t.actor, { name: 'X' });
    await expectCode(() => addTemplateItem(db, t.workspace.id, id, { name: '  ', required: true, requiresExpiry: false }), 'name_required');
  });

  it('cannot be read, extended or deleted from another workspace', async () => {
    const a = await makeTenant(db);
    const b = await makeTenant(db);
    const tpl = listTemplates(db, a.workspace.id)[0]!;
    expect(getTemplate(db, b.workspace.id, tpl.id)).toBeNull();
    await expectCode(() => addTemplateItem(db, b.workspace.id, tpl.id, { name: 'Injected', required: true, requiresExpiry: false }), 'not_found');
    await expectCode(() => deleteTemplateItem(db, b.workspace.id, tpl.items[0]!.id), 'not_found');
    await expectCode(() => deleteTemplate(db, b.workspace.id, b.actor, tpl.id), 'not_found');
    expect(getTemplate(db, a.workspace.id, tpl.id)!.items).toHaveLength(tpl.items.length);
  });

  it('deleting a template keeps requests already created from it', async () => {
    const t = await makeTenant(db);
    const tpl = listTemplates(db, t.workspace.id)[0]!;
    const requestId = createRequest(db, t.workspace, t.actor, { recipientId: addRecipient(db, t), templateId: tpl.id });
    deleteTemplate(db, t.workspace.id, t.actor, tpl.id);
    expect(getTemplate(db, t.workspace.id, tpl.id)).toBeNull();
    expect(count(db, 'template_items', 'template_id = ?', tpl.id)).toBe(0);
    expect(count(db, 'request_items', 'request_id = ?', requestId)).toBe(tpl.items.length);
    expect(db.prepare('SELECT template_id FROM requests WHERE id = ?').get(requestId)).toEqual({ template_id: null });
  });
});

describe('branding (white-label, Business only)', () => {
  it('is refused on Free and Pro', async () => {
    const free = await makeTenant(db);
    const pro = await makeTenant(db, { plan: 'pro' });
    await expectCode(() => updateBranding(db, free.workspace, free.actor, { color: '#112233' }), 'plan_required');
    await expectCode(() => updateBranding(db, pro.workspace, pro.actor, { color: '#112233' }), 'plan_required');
  });

  it('stores a validated colour and logo on Business', async () => {
    const t = await makeTenant(db, { plan: 'business' });
    updateBranding(db, t.workspace, t.actor, { color: '#AABBCC', logo: PNG });
    const ws = reload(db, t).workspace;
    expect(getBranding(ws)).toEqual({ color: '#aabbcc', hasLogo: true });
    expect(readLogo(ws)).toMatchObject({ mime: 'image/png' });
    expect(readLogo(ws)!.bytes.equals(PNG)).toBe(true);
    expect(listAudit(db, ws.id)[0]!.action).toBe('workspace.branding_updated');
  });

  it.each(['red', '#12345', '#12345g', 'url(javascript:1)', '#112233; background:url(x)'])('rejects colour %j', async (color) => {
    const t = await makeTenant(db, { plan: 'business' });
    await expectCode(() => updateBranding(db, t.workspace, t.actor, { color }), 'color_invalid');
  });

  it('rejects logos that are not PNG/JPG or are too large', async () => {
    const t = await makeTenant(db, { plan: 'business' });
    await expectCode(() => updateBranding(db, t.workspace, t.actor, { color: '', logo: PDF }), 'logo_invalid');
    await expectCode(() => updateBranding(db, t.workspace, t.actor, { color: '', logo: Buffer.from('<svg onload=alert(1)>') }), 'logo_invalid');
    const huge = Buffer.concat([PNG, Buffer.alloc(1024 * 1024)]);
    await expectCode(() => updateBranding(db, t.workspace, t.actor, { color: '', logo: huge }), 'logo_invalid');
  });

  it('removes the logo on request and hides branding after a downgrade', async () => {
    const t = await makeTenant(db, { plan: 'business' });
    updateBranding(db, t.workspace, t.actor, { color: '#aabbcc', logo: PNG });
    setPlan(db, t.workspace.id, 'free');
    const downgraded = reload(db, t).workspace;
    expect(getBranding(downgraded)).toEqual({ color: null, hasLogo: false });
    expect(readLogo(downgraded)).toBeNull();

    setPlan(db, t.workspace.id, 'business');
    updateBranding(db, reload(db, t).workspace, t.actor, { color: '', removeLogo: true });
    expect(getBranding(reload(db, t).workspace)).toEqual({ color: null, hasLogo: false });
  });

  it('renames the workspace with validation', async () => {
    const t = await makeTenant(db);
    renameWorkspace(db, t.workspace.id, '  New   Name ');
    expect(reload(db, t).workspace.name).toBe('New Name');
    await expectCode(() => renameWorkspace(db, t.workspace.id, ''), 'name_required');
  });
});
