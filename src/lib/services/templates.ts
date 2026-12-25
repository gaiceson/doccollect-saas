import type { Db } from '../db';
import { AppError } from '../errors';
import { newId } from '../ids';
import { logAudit } from '../audit';
import { optionalText, requireText } from '../validate';
import type { Actor, Locale, TemplateItemRow, TemplateRow } from '../types';

export interface TemplateItemInput {
  name: string;
  required: boolean;
  requiresExpiry: boolean;
}

interface DefaultTemplate {
  name: string;
  description: string;
  items: TemplateItemInput[];
}

const item = (name: string, required: boolean, requiresExpiry: boolean): TemplateItemInput => ({ name, required, requiresExpiry });

/** The three starter templates every new workspace receives, in the owner's language. */
export const DEFAULT_TEMPLATES: Record<Locale, DefaultTemplate[]> = {
  en: [
    {
      name: 'Vendor Onboarding',
      description: 'W-8BEN, business license and insurance for new suppliers.',
      items: [item('W-8BEN / W-9 Tax Form', true, false), item('Business License', true, true), item('Certificate of Insurance', true, true), item('Bank Account Confirmation', false, false)],
    },
    {
      name: 'Employee KYC',
      description: 'Identity and eligibility documents for new hires.',
      items: [item('Government-issued Photo ID', true, true), item('Proof of Address', true, false), item('Signed Employment Contract', true, false), item('Work Permit / Visa', false, true)],
    },
    {
      name: 'Tenant Screening',
      description: 'Identity and income verification for rental applicants.',
      items: [item('Photo ID', true, true), item('Proof of Income', true, false), item('Bank Statements (last 3 months)', true, false), item('Reference Letter', false, false)],
    },
  ],
  ko: [
    {
      name: '거래처 온보딩 (Vendor Onboarding)',
      description: '신규 거래처용 W-8BEN, 사업자등록증, 보험 증빙.',
      items: [item('W-8BEN / W-9 세무 양식', true, false), item('사업자등록증', true, true), item('보험 가입 증명서', true, true), item('통장 사본', false, false)],
    },
    {
      name: '직원 KYC (Employee KYC)',
      description: '신규 입사자 신원 및 자격 확인 서류.',
      items: [item('신분증 사본', true, true), item('주소 증빙 서류', true, false), item('서명된 근로계약서', true, false), item('취업 비자 / 체류 자격 증명', false, true)],
    },
    {
      name: '임차인 심사 (Tenant Screening)',
      description: '임대 신청자의 신원 및 소득 확인.',
      items: [item('신분증 사본', true, true), item('소득 증빙 서류', true, false), item('최근 3개월 은행 거래내역', true, false), item('추천서', false, false)],
    },
  ],
};

function insertTemplate(db: Db, workspaceId: string, name: string, description: string, items: TemplateItemInput[], now: number): string {
  const id = newId();
  db.prepare('INSERT INTO templates (id, workspace_id, name, description, created_at) VALUES (?, ?, ?, ?, ?)').run(id, workspaceId, name, description, now);
  const stmt = db.prepare('INSERT INTO template_items (id, template_id, workspace_id, name, required, requires_expiry, sort) VALUES (?, ?, ?, ?, ?, ?, ?)');
  items.forEach((it, i) => stmt.run(newId(), id, workspaceId, it.name, it.required ? 1 : 0, it.requiresExpiry ? 1 : 0, i));
  return id;
}

export function seedDefaultTemplates(db: Db, workspaceId: string, locale: Locale, now: number = Date.now()): void {
  DEFAULT_TEMPLATES[locale].forEach((t, i) => insertTemplate(db, workspaceId, t.name, t.description, t.items, now + i));
}

export type TemplateWithItems = TemplateRow & { items: TemplateItemRow[] };

export function listTemplates(db: Db, workspaceId: string): TemplateWithItems[] {
  const templates = db.prepare('SELECT * FROM templates WHERE workspace_id = ? ORDER BY created_at, name').all(workspaceId) as TemplateRow[];
  const items = db.prepare('SELECT * FROM template_items WHERE workspace_id = ? ORDER BY sort, name').all(workspaceId) as TemplateItemRow[];
  return templates.map((t) => ({ ...t, items: items.filter((i) => i.template_id === t.id) }));
}

export function getTemplate(db: Db, workspaceId: string, templateId: string): TemplateWithItems | null {
  const t = db.prepare('SELECT * FROM templates WHERE id = ? AND workspace_id = ?').get(templateId, workspaceId) as TemplateRow | undefined;
  if (!t) return null;
  const items = db.prepare('SELECT * FROM template_items WHERE template_id = ? AND workspace_id = ? ORDER BY sort, name').all(templateId, workspaceId) as TemplateItemRow[];
  return { ...t, items };
}

export function createTemplate(db: Db, workspaceId: string, actor: Actor, input: { name: unknown; description?: unknown }): string {
  const name = requireText(input.name, 120);
  const description = optionalText(input.description, 300);
  return db.transaction(() => {
    const id = insertTemplate(db, workspaceId, name, description, [], Date.now());
    logAudit(db, { workspaceId, actor, action: 'template.created', entityType: 'template', entityId: id, detail: name });
    return id;
  })();
}

export function addTemplateItem(db: Db, workspaceId: string, templateId: string, input: { name: unknown; required: boolean; requiresExpiry: boolean }): string {
  const name = requireText(input.name, 160);
  if (!getTemplate(db, workspaceId, templateId)) throw new AppError('not_found');
  const next = db.prepare('SELECT COALESCE(MAX(sort), -1) + 1 AS n FROM template_items WHERE template_id = ?').get(templateId) as { n: number };
  const id = newId();
  db.prepare('INSERT INTO template_items (id, template_id, workspace_id, name, required, requires_expiry, sort) VALUES (?, ?, ?, ?, ?, ?, ?)').run(
    id,
    templateId,
    workspaceId,
    name,
    input.required ? 1 : 0,
    input.requiresExpiry ? 1 : 0,
    next.n,
  );
  return id;
}

export function deleteTemplateItem(db: Db, workspaceId: string, itemId: string): void {
  const res = db.prepare('DELETE FROM template_items WHERE id = ? AND workspace_id = ?').run(itemId, workspaceId);
  if (res.changes === 0) throw new AppError('not_found');
}

/** Requests already created from a template keep their own copy of the items. */
export function deleteTemplate(db: Db, workspaceId: string, actor: Actor, templateId: string): void {
  const t = getTemplate(db, workspaceId, templateId);
  if (!t) throw new AppError('not_found');
  db.transaction(() => {
    db.prepare('DELETE FROM templates WHERE id = ? AND workspace_id = ?').run(templateId, workspaceId);
    logAudit(db, { workspaceId, actor, action: 'template.deleted', entityType: 'template', entityId: templateId, detail: t.name });
  })();
}
