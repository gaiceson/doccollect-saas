import { openDb, type Db } from '@/lib/db';
import { AppError, type ErrorCode } from '@/lib/errors';
import type { Plan } from '@/lib/plans';
import { getWorkspace, signup } from '@/lib/services/auth';
import { createRecipient } from '@/lib/services/recipients';
import { createRequest, getRequestDetail, portalPath, type ItemWithFile } from '@/lib/services/requests';
import { listTemplates } from '@/lib/services/templates';
import type { Actor, Locale, UserRow, WorkspaceRow } from '@/lib/types';

export function testDb(): Db {
  return openDb(':memory:');
}

export const PDF = Buffer.from('%PDF-1.4\n1 0 obj\n<< /Type /Catalog >>\nendobj\ntrailer\n<< /Root 1 0 R >>\n%%EOF\n');
export const PNG = Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), Buffer.alloc(32, 1)]);
export const JPG = Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), Buffer.alloc(32, 2)]);
export const EXE = Buffer.concat([Buffer.from('MZ'), Buffer.alloc(64, 0)]);

let seq = 0;

export interface Tenant {
  workspace: WorkspaceRow;
  user: UserRow;
  actor: Actor;
}

export async function makeTenant(db: Db, opts: { plan?: Plan; locale?: Locale; name?: string } = {}): Promise<Tenant> {
  seq += 1;
  const email = `owner${seq}@example.com`;
  const { userId, workspaceId } = await signup(db, { email, password: 'correct horse battery', name: `Owner ${seq}`, workspaceName: opts.name ?? `Workspace ${seq}`, locale: opts.locale ?? 'en' });
  if (opts.plan && opts.plan !== 'free') setPlan(db, workspaceId, opts.plan);
  const user = db.prepare('SELECT * FROM users WHERE id = ?').get(userId) as UserRow;
  return { workspace: getWorkspace(db, workspaceId)!, user, actor: { type: 'user', label: email, userId, ip: '203.0.113.7' } };
}

export function setPlan(db: Db, workspaceId: string, plan: Plan): void {
  db.prepare(`UPDATE workspaces SET plan = ?, plan_status = ? WHERE id = ?`).run(plan, plan === 'free' ? 'none' : 'active', workspaceId);
}

export function reload(db: Db, t: Tenant): Tenant {
  return { ...t, workspace: getWorkspace(db, t.workspace.id)! };
}

export function addRecipient(db: Db, t: Tenant, n = 1, locale: Locale = 'en'): string {
  return createRecipient(db, t.workspace, t.actor, { companyName: `Vendor ${n} Ltd`, contactName: `Contact ${n}`, email: `vendor${n}@example.org`, locale });
}

export interface Scenario extends Tenant {
  recipientId: string;
  requestId: string;
  token: string;
  items: ItemWithFile[];
}

/** A tenant with one recipient and one active "Vendor Onboarding" request (4 documents). */
export async function makeScenario(db: Db, opts: { plan?: Plan; locale?: Locale } = {}): Promise<Scenario> {
  const t = await makeTenant(db, opts);
  const recipientId = addRecipient(db, t);
  const templateId = listTemplates(db, t.workspace.id)[0]!.id;
  const requestId = createRequest(db, t.workspace, t.actor, { recipientId, templateId });
  const detail = getRequestDetail(db, t.workspace.id, requestId)!;
  return { ...t, recipientId, requestId, token: portalPath(db, detail.request).slice('/r/'.length), items: detail.items };
}

export function itemNamed(items: ItemWithFile[], part: string): ItemWithFile {
  const found = items.find((i) => i.name.includes(part));
  if (!found) throw new Error(`No item matching "${part}"`);
  return found;
}

/** Asserts that `fn` fails with the given AppError code (sync or async). */
export async function expectCode(fn: () => unknown, code: ErrorCode): Promise<void> {
  let caught: unknown;
  try {
    await fn();
  } catch (e) {
    caught = e;
  }
  if (!(caught instanceof AppError)) throw new Error(`Expected AppError("${code}") but got ${caught === undefined ? 'no error' : String(caught)}`);
  if (caught.code !== code) throw new Error(`Expected AppError("${code}") but got AppError("${caught.code}")`);
}

export function count(db: Db, table: string, where = '1=1', ...params: unknown[]): number {
  return (db.prepare(`SELECT COUNT(*) AS n FROM ${table} WHERE ${where}`).get(...params) as { n: number }).n;
}

/** The file currently attached to a document — what a reviewer would have on screen. */
export function fileOf(db: Db, itemId: string): string {
  return (db.prepare('SELECT current_file_id AS f FROM request_items WHERE id = ?').get(itemId) as { f: string | null } | undefined)?.f ?? '';
}
