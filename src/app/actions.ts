'use server';

import { redirect } from 'next/navigation';
import { revalidatePath } from 'next/cache';
import { getDb } from '@/lib/db';
import { AppError, attempt, type ErrorCode } from '@/lib/errors';
import { getDict, safeNextPath } from '@/lib/i18n';
import { getLocale } from '@/lib/i18n/server';
import { hit } from '@/lib/rate-limit';
import { isPaidPlan } from '@/lib/plans';
import { field, toLocale } from '@/lib/validate';
import { actorOf, clearSessionCookie, requestIp, requireAuth, SESSION_COOKIE, setSessionCookie } from '@/lib/auth/current';
import { createSession, destroySession, login, signup } from '@/lib/services/auth';
import { createRecipient, deleteRecipient } from '@/lib/services/recipients';
import { addTemplateItem, createTemplate, deleteTemplate, deleteTemplateItem } from '@/lib/services/templates';
import { archiveRequest, createRequest, createSampleRequest, regenerateLink, resendInvite } from '@/lib/services/requests';
import { approveItem, rejectItem } from '@/lib/services/review';
import { MAX_LOGO_BYTES, renameWorkspace, updateBranding } from '@/lib/services/branding';
import { startPlanChange } from '@/lib/billing/webhook';
import { cookies } from 'next/headers';

/** `?plan=` suffix that carries a paid plan chosen on the landing page through sign-in. */
function planQuery(form: FormData): string {
  const plan = field(form, 'plan');
  return isPaidPlan(plan) ? `?plan=${plan}` : '';
}

type FlashKey = 'saved' | 'created' | 'deleted' | 'approved' | 'rejected' | 'archived' | 'regenerated' | 'invited' | 'upgraded' | 'linked' | 'sample';

function withParam(path: string, key: 'ok' | 'error', value: string): string {
  const [base, hash] = path.split('#');
  return `${base}${base!.includes('?') ? '&' : '?'}${key}=${encodeURIComponent(value)}${hash ? `#${hash}` : ''}`;
}

/** Redirects back with a translatable error code in the query string. */
function fail(path: string, code: ErrorCode): never {
  redirect(withParam(path, 'error', code));
}

function done(path: string, flash: FlashKey): never {
  revalidatePath('/dashboard', 'layout');
  redirect(withParam(path, 'ok', flash));
}

/** Where a review form came from; only dashboard paths are honoured. */
function backPath(form: FormData, fallback: string): string {
  const p = safeNextPath(field(form, 'back'), fallback);
  return p === '/dashboard' || p.startsWith('/dashboard/') || p.startsWith('/dashboard?') ? p : fallback;
}

// ── Auth ─────────────────────────────────────────────────────────────

export async function signupAction(form: FormData): Promise<void> {
  const db = getDb();
  const plan = planQuery(form);
  if (!hit(db, 'signupIp', await requestIp()).ok) fail(`/signup${plan}`, 'rate_limited');
  const locale = await getLocale();
  const res = await attempt(() =>
    signup(db, { email: field(form, 'email'), password: field(form, 'password'), name: field(form, 'name'), workspaceName: field(form, 'workspaceName'), locale }),
  );
  if (!res.ok) fail(`/signup${plan}`, res.code);
  await setSessionCookie(createSession(db, res.value.userId).token);
  redirect(plan ? `/dashboard/billing${plan}` : '/dashboard');
}

export async function loginAction(form: FormData): Promise<void> {
  const db = getDb();
  const email = field(form, 'email').trim().toLowerCase().slice(0, 254);
  // Both limits are always charged, so neither one IP nor one mailbox can be brute-forced.
  const byIp = hit(db, 'loginIp', await requestIp());
  const byEmail = hit(db, 'loginEmail', email);
  const plan = planQuery(form);
  if (!byIp.ok || !byEmail.ok) fail(`/login${plan}`, 'rate_limited');
  const res = await attempt(() => login(db, email, field(form, 'password')));
  if (!res.ok) fail(`/login${plan}`, res.code);
  await setSessionCookie(createSession(db, res.value.id).token);
  redirect(plan ? `/dashboard/billing${plan}` : '/dashboard');
}

export async function logoutAction(): Promise<void> {
  destroySession(getDb(), (await cookies()).get(SESSION_COOKIE)?.value);
  await clearSessionCookie();
  redirect('/login');
}

// ── Recipients ───────────────────────────────────────────────────────

export async function createRecipientAction(form: FormData): Promise<void> {
  const ctx = await requireAuth();
  const actor = await actorOf(ctx);
  const res = await attempt(() =>
    createRecipient(getDb(), ctx.workspace, actor, {
      companyName: field(form, 'companyName'),
      contactName: field(form, 'contactName'),
      email: field(form, 'email'),
      locale: toLocale(field(form, 'locale')),
    }),
  );
  if (!res.ok) fail('/dashboard/recipients', res.code);
  done('/dashboard/recipients', 'created');
}

export async function deleteRecipientAction(form: FormData): Promise<void> {
  const ctx = await requireAuth();
  const actor = await actorOf(ctx);
  const res = await attempt(() => deleteRecipient(getDb(), ctx.workspace.id, actor, field(form, 'id')));
  if (!res.ok) fail('/dashboard/recipients', res.code);
  done('/dashboard/recipients', 'deleted');
}

// ── Templates ────────────────────────────────────────────────────────

export async function createTemplateAction(form: FormData): Promise<void> {
  const ctx = await requireAuth();
  const actor = await actorOf(ctx);
  const res = await attempt(() => createTemplate(getDb(), ctx.workspace.id, actor, { name: field(form, 'name'), description: field(form, 'description') }));
  if (!res.ok) fail('/dashboard/templates', res.code);
  done(`/dashboard/templates/${res.value}`, 'created');
}

export async function addTemplateItemAction(form: FormData): Promise<void> {
  const ctx = await requireAuth();
  const templateId = field(form, 'templateId');
  const path = `/dashboard/templates/${encodeURIComponent(templateId)}`;
  const res = await attempt(() =>
    addTemplateItem(getDb(), ctx.workspace.id, templateId, { name: field(form, 'name'), required: form.get('required') === 'on', requiresExpiry: form.get('requiresExpiry') === 'on' }),
  );
  if (!res.ok) fail(res.code === 'not_found' ? '/dashboard/templates' : path, res.code);
  done(path, 'saved');
}

export async function deleteTemplateItemAction(form: FormData): Promise<void> {
  const ctx = await requireAuth();
  const path = `/dashboard/templates/${encodeURIComponent(field(form, 'templateId'))}`;
  const res = await attempt(() => deleteTemplateItem(getDb(), ctx.workspace.id, field(form, 'id')));
  if (!res.ok) fail('/dashboard/templates', res.code);
  done(path, 'deleted');
}

export async function deleteTemplateAction(form: FormData): Promise<void> {
  const ctx = await requireAuth();
  const actor = await actorOf(ctx);
  const res = await attempt(() => deleteTemplate(getDb(), ctx.workspace.id, actor, field(form, 'id')));
  if (!res.ok) fail('/dashboard/templates', res.code);
  done('/dashboard/templates', 'deleted');
}

// ── Requests ─────────────────────────────────────────────────────────

export async function createRequestAction(form: FormData): Promise<void> {
  const ctx = await requireAuth();
  const actor = await actorOf(ctx);
  const res = await attempt(() =>
    createRequest(getDb(), ctx.workspace, actor, { recipientId: field(form, 'recipientId'), templateId: field(form, 'templateId'), title: field(form, 'title') }),
  );
  if (!res.ok) fail('/dashboard/requests', res.code);
  done(`/dashboard/requests/${res.value}`, 'created');
}

/** Onboarding: an example recipient (the signed-in user's own email) and one example request, in one click. */
export async function createSampleRequestAction(): Promise<void> {
  const ctx = await requireAuth();
  const actor = await actorOf(ctx);
  const locale = await getLocale();
  const res = await attempt(() =>
    createSampleRequest(getDb(), ctx.workspace, actor, { companyName: getDict(locale).dash.sampleCompany, contactName: ctx.user.name, email: ctx.user.email, locale }),
  );
  if (!res.ok) fail('/dashboard', res.code);
  done(`/dashboard/requests/${res.value}`, 'sample');
}

async function requestAction(form: FormData, flash: FlashKey, run: (requestId: string) => Promise<void> | void): Promise<never> {
  const requestId = field(form, 'id');
  const res = await attempt(() => run(requestId));
  if (!res.ok) fail(res.code === 'not_found' ? '/dashboard/requests' : `/dashboard/requests/${encodeURIComponent(requestId)}`, res.code);
  done(`/dashboard/requests/${encodeURIComponent(requestId)}`, flash);
}

export async function archiveRequestAction(form: FormData): Promise<void> {
  const ctx = await requireAuth();
  const actor = await actorOf(ctx);
  await requestAction(form, 'archived', (id) => archiveRequest(getDb(), ctx.workspace.id, actor, id));
}

export async function regenerateLinkAction(form: FormData): Promise<void> {
  const ctx = await requireAuth();
  const actor = await actorOf(ctx);
  await requestAction(form, 'regenerated', (id) => void regenerateLink(getDb(), ctx.workspace.id, actor, id));
}

export async function resendInviteAction(form: FormData): Promise<void> {
  const ctx = await requireAuth();
  const actor = await actorOf(ctx);
  await requestAction(form, 'invited', (id) => resendInvite(getDb(), ctx.workspace, actor, id));
}

// ── Review ───────────────────────────────────────────────────────────

export async function approveItemAction(form: FormData): Promise<void> {
  const ctx = await requireAuth();
  const actor = await actorOf(ctx);
  const back = backPath(form, '/dashboard');
  const res = await attempt(() => approveItem(getDb(), ctx.workspace.id, actor, field(form, 'itemId'), field(form, 'fileId')));
  if (!res.ok) fail(back, res.code);
  done(back, 'approved');
}

export async function rejectItemAction(form: FormData): Promise<void> {
  const ctx = await requireAuth();
  const actor = await actorOf(ctx);
  const back = backPath(form, '/dashboard');
  const res = await attempt(() => rejectItem(getDb(), ctx.workspace, actor, field(form, 'itemId'), field(form, 'reason'), field(form, 'fileId')));
  if (!res.ok) fail(back, res.code);
  done(back, 'rejected');
}

// ── Billing ──────────────────────────────────────────────────────────

export async function startCheckoutAction(form: FormData): Promise<void> {
  const ctx = await requireAuth();
  const plan = field(form, 'plan');
  const res = await attempt(async () => {
    if (!isPaidPlan(plan)) throw new AppError('invalid_input');
    return startPlanChange(getDb(), ctx.workspace, { ...(await actorOf(ctx)), email: ctx.user.email }, plan);
  });
  if (!res.ok) fail('/dashboard/billing', res.code);
  if (res.value.kind === 'upgraded') done('/dashboard/billing', 'upgraded');
  if (res.value.kind === 'pending') redirect('/dashboard/billing');
  redirect(res.value.url);
}

// ── Settings ─────────────────────────────────────────────────────────

export async function renameWorkspaceAction(form: FormData): Promise<void> {
  const ctx = await requireAuth();
  const res = await attempt(() => renameWorkspace(getDb(), ctx.workspace.id, field(form, 'name')));
  if (!res.ok) fail('/dashboard/settings', res.code);
  done('/dashboard/settings', 'saved');
}

export async function updateBrandingAction(form: FormData): Promise<void> {
  const ctx = await requireAuth();
  const actor = await actorOf(ctx);
  const logo = form.get('logo');
  const res = await attempt(async () => {
    if (logo instanceof File && logo.size > MAX_LOGO_BYTES) throw new AppError('logo_invalid');
    updateBranding(getDb(), ctx.workspace, actor, {
      color: field(form, 'color'),
      logo: logo instanceof File && logo.size > 0 ? new Uint8Array(await logo.arrayBuffer()) : null,
      removeLogo: form.get('removeLogo') === 'on',
    });
  });
  if (!res.ok) fail('/dashboard/settings', res.code);
  done('/dashboard/settings', 'saved');
}
