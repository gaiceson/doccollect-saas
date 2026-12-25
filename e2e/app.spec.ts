import { expect, test, type Browser, type Locator, type Page } from '@playwright/test';

const PDF = Buffer.from('%PDF-1.4\n1 0 obj\n<< /Type /Catalog >>\nendobj\ntrailer\n<< /Root 1 0 R >>\n%%EOF\n');
const PASSWORD = 'correct horse battery';

let seq = 0;
const unique = () => `${Date.now().toString(36)}${++seq}`;

async function signup(page: Page, workspaceName = 'Haein Logistics'): Promise<string> {
  const email = `owner-${unique()}@example.com`;
  await page.goto('/signup');
  await page.getByLabel('Your name').fill('Dana Kim');
  await page.getByLabel('Company / workspace name').fill(workspaceName);
  await page.getByLabel('Work email').fill(email);
  await page.getByLabel('Password').fill(PASSWORD);
  await page.getByRole('button', { name: 'Create workspace' }).click();
  await expect(page).toHaveURL(/\/dashboard$/);
  return email;
}

async function addRecipient(page: Page, company: string): Promise<void> {
  await page.goto('/dashboard/recipients');
  await page.getByLabel('Company', { exact: true }).fill(company);
  await page.getByLabel('Contact name').fill('Jordan Lee');
  await page.getByLabel('Email', { exact: true }).fill(`${unique()}@vendor.example`);
  await page.getByRole('button', { name: 'Add recipient' }).click();
}

/** Creates a Vendor Onboarding request for the first recipient and returns its magic link. */
async function createRequest(page: Page): Promise<string> {
  await page.goto('/dashboard/requests');
  await page.getByRole('button', { name: 'Create request & send link' }).click();
  await expect(page).toHaveURL(/\/dashboard\/requests\/[\w-]{22}\?ok=created$/);
  return page.getByTestId('magic-link').inputValue();
}

/** A browser context with no session cookie: what the recipient sees. */
async function asRecipient(browser: Browser, link: string): Promise<Page> {
  const page = await (await browser.newContext()).newPage();
  await page.goto(link);
  return page;
}

const portalItem = (page: Page, name: string): Locator => page.locator(`[data-testid="portal-item"][data-item="${name}"]`);

async function upload(item: Locator, file: { name: string; mimeType: string; buffer: Buffer }, expiresOn?: string): Promise<void> {
  await item.locator('input[type="file"]').setInputFiles(file);
  if (expiresOn) await item.locator('input[type="date"]').fill(expiresOn);
  await item.locator('button').click();
}

const pdf = (name: string) => ({ name, mimeType: 'application/pdf', buffer: PDF });

test.describe('public pages', () => {
  for (const [path, title] of [
    ['/terms', 'Terms of Service'],
    ['/privacy', 'Privacy Policy'],
    ['/refund', 'Refund Policy'],
  ] as const) {
    test(`${path} returns 200 without login and shows the business details`, async ({ page, request }) => {
      const res = await request.get(path, { maxRedirects: 0 });
      expect(res.status()).toBe(200);

      await page.goto(path);
      await expect(page.getByRole('heading', { level: 1, name: title })).toBeVisible();
      const body = page.locator('article');
      await expect(body).toContainText('해인링크 (HAEIN LINK)');
      await expect(body).toContainText('손동현 (Donghyun Son)');
      await expect(body).toContainText('253-46-00451');
      await expect(body).toContainText('서울특별시 구로구 가마산로 280, 14층 1404호 (08302)');
      await expect(body).toContainText('gaiceson@gmail.com');
    });
  }

  test('footer links to all three legal pages', async ({ page }) => {
    await page.goto('/');
    const footer = page.locator('footer.site-footer');
    await expect(footer.getByRole('link', { name: 'Terms of Service' })).toHaveAttribute('href', '/terms');
    await expect(footer.getByRole('link', { name: 'Privacy Policy' })).toHaveAttribute('href', '/privacy');
    await expect(footer.getByRole('link', { name: 'Refund Policy' })).toHaveAttribute('href', '/refund');
    await expect(footer).toContainText('253-46-00451');
  });

  test('landing page is English by default and switches to Korean with the EN/KO toggle', async ({ page }) => {
    await page.goto('/');
    await expect(page.locator('html')).toHaveAttribute('lang', 'en');
    await expect(page.getByRole('heading', { level: 1 })).toContainText('Stop chasing paperwork');
    await expect(page.locator('[data-plan="pro"]')).toContainText('$49');
    await expect(page.locator('[data-plan="business"]')).toContainText('$99');

    await page.getByRole('link', { name: 'KO', exact: true }).click();
    await expect(page.locator('html')).toHaveAttribute('lang', 'ko');
    await expect(page.getByRole('heading', { level: 1 })).toContainText('서류 독촉은 그만');

    // The choice persists across pages, including legal pages.
    await page.goto('/refund');
    await expect(page.getByRole('heading', { level: 1, name: '환불정책' })).toBeVisible();
    await page.getByRole('link', { name: 'EN', exact: true }).click();
    await expect(page).toHaveURL(/\/refund$/);
    await expect(page.getByRole('heading', { level: 1, name: 'Refund Policy' })).toBeVisible();
  });

  test('health check and security headers', async ({ request }) => {
    const health = await request.get('/api/health');
    expect(await health.json()).toEqual({ ok: true });
    const home = await request.get('/');
    expect(home.headers()['x-frame-options']).toBe('DENY');
    expect(home.headers()['x-content-type-options']).toBe('nosniff');
  });
});

test.describe('authentication', () => {
  test('dashboard requires login; wrong password is rejected; logout ends the session', async ({ page }) => {
    await page.goto('/dashboard');
    await expect(page).toHaveURL(/\/login$/);

    const email = await signup(page);
    await expect(page.getByTestId('workspace-name')).toHaveText('Haein Logistics');
    await expect(page.getByTestId('plan-badge')).toHaveText('Free');
    const cookie = (await page.context().cookies()).find((c) => c.name === 'dc_session');
    expect(cookie?.httpOnly).toBe(true);
    expect(cookie?.sameSite).toBe('Lax');

    await page.getByRole('button', { name: 'Log out' }).click();
    await expect(page).toHaveURL(/\/login$/);
    await page.goto('/dashboard/requests');
    await expect(page).toHaveURL(/\/login$/);

    await page.getByLabel('Work email').fill(email);
    await page.getByLabel('Password').fill('wrong password');
    await page.getByRole('button', { name: 'Log in' }).click();
    await expect(page.getByTestId('flash-error')).toHaveText('Incorrect email or password.');

    await page.getByLabel('Work email').fill(email);
    await page.getByLabel('Password').fill(PASSWORD);
    await page.getByRole('button', { name: 'Log in' }).click();
    await expect(page).toHaveURL(/\/dashboard$/);
  });

  test('signup validation errors are shown in the selected language', async ({ page }) => {
    const email = await signup(page);
    await page.getByRole('button', { name: 'Log out' }).click();
    await page.goto('/api/lang?l=ko&next=/signup');
    await page.getByLabel('이름', { exact: true }).fill('김다나');
    await page.getByLabel('회사 / 워크스페이스 이름').fill('해인물류');
    await page.getByLabel('업무용 이메일').fill(email);
    await page.getByLabel('비밀번호').fill(PASSWORD);
    await page.getByRole('button', { name: '워크스페이스 만들기' }).click();
    await expect(page.getByTestId('flash-error')).toHaveText('이미 가입된 이메일입니다.');
  });
});

test.describe('document collection flow', () => {
  test('request → recipient upload → approve / reject → re-upload, with audit trail', async ({ page, browser }) => {
    await signup(page);

    // Three starter templates are provided.
    await page.goto('/dashboard/templates');
    await expect(page.getByTestId('template-card')).toHaveCount(3);
    await expect(page.getByTestId('template-card').first()).toContainText('Vendor Onboarding');

    await addRecipient(page, 'Acme Supplies Ltd');
    await expect(page.getByTestId('flash-ok')).toHaveText('Created.');
    await expect(page.getByTestId('recipient-row')).toContainText('Acme Supplies Ltd');

    const link = await createRequest(page);
    expect(link).toMatch(/\/r\/[\w-]{22}\.[\w-]{43}$/);
    await expect(page.getByTestId('item-row')).toHaveCount(4);

    // ── Recipient: no login, sees the requested documents ──
    const portal = await asRecipient(browser, link);
    await expect(portal.getByRole('heading', { level: 1, name: 'Vendor Onboarding' })).toBeVisible();
    await expect(portal.getByTestId('portal-org')).toHaveText('Haein Logistics');
    await expect(portal.getByTestId('portal-item')).toHaveCount(4);
    const license = portalItem(portal, 'Business License');
    const taxForm = portalItem(portal, 'W-8BEN / W-9 Tax Form');
    await expect(license.locator('.badge')).toHaveText('Pending');

    await upload(license, pdf('license.pdf'), '2031-06-30');
    await expect(portal.getByTestId('flash-ok')).toHaveText('Upload received. Thank you!');
    await expect(license.locator('.badge')).toHaveText('Uploaded');
    await expect(license).toContainText('license.pdf');
    await expect(license).toContainText('2031-06-30');

    await upload(taxForm, pdf('w8ben.pdf'));
    await expect(taxForm.locator('.badge')).toHaveText('Uploaded');

    // ── Owner: one-click approve and reject from the dashboard ──
    await page.goto('/dashboard');
    await expect(page.getByTestId('stat-review')).toHaveText('2');
    await expect(page.getByTestId('review-row')).toHaveCount(2);

    await page.getByTestId('review-row').filter({ hasText: 'Business License' }).getByRole('button', { name: 'Approve' }).click();
    await expect(page.getByTestId('flash-ok')).toHaveText('Document approved.');
    await expect(page.getByTestId('review-row')).toHaveCount(1);
    await expect(page.getByTestId('stat-completion')).toHaveText('25%');

    const taxRow = page.getByTestId('review-row').filter({ hasText: 'W-8BEN' });
    await taxRow.getByLabel('Rejection reason').fill('Signature page is missing');
    await taxRow.getByRole('button', { name: 'Reject' }).click();
    await expect(page.getByTestId('flash-ok')).toContainText('Document rejected');
    await expect(page.getByTestId('review-row')).toHaveCount(0);

    // The owner can download the stored file; an anonymous visitor cannot.
    await page.goto('/dashboard/requests');
    await page.getByTestId('request-row').getByRole('link').click();
    const fileHref = await page.locator('[data-item="Business License"] a[href^="/api/files/"]').getAttribute('href');
    const owned = await page.request.get(fileHref!);
    expect(owned.status()).toBe(200);
    expect(owned.headers()['content-type']).toBe('application/pdf');
    expect(owned.headers()['content-disposition']).toContain('attachment');
    expect((await owned.body()).equals(PDF)).toBe(true);
    expect((await portal.request.get(fileHref!)).status()).toBe(401);

    // ── Recipient: sees the reason and uploads a corrected file ──
    await portal.reload();
    await expect(license.locator('.badge')).toHaveText('Approved');
    await expect(license.locator('input[type="file"]')).toHaveCount(0);
    await expect(taxForm.locator('.badge')).toHaveText('Rejected');
    await expect(taxForm.getByTestId('reject-reason')).toContainText('Signature page is missing');
    await expect(portal.getByTestId('portal-progress')).toHaveText('1/4');

    await upload(taxForm, pdf('w8ben-signed.pdf'));
    await expect(taxForm.locator('.badge')).toHaveText('Uploaded');
    await expect(taxForm.getByTestId('reject-reason')).toHaveCount(0);

    // ── Audit log records every step ──
    await page.goto('/dashboard/audit');
    await expect(page.locator('[data-action="document.uploaded"]')).toHaveCount(3);
    await expect(page.locator('[data-action="document.approved"]')).toHaveCount(1);
    await expect(page.locator('[data-action="document.rejected"]')).toContainText('Signature page is missing');
    await expect(page.locator('[data-action="request.created"]')).toHaveCount(1);
  });

  test('portal rejects disguised files and missing expiry dates, and works in Korean', async ({ page, browser }) => {
    await signup(page);
    await addRecipient(page, 'Borealis Freight');
    const portal = await asRecipient(browser, await createRequest(page));
    const taxForm = portalItem(portal, 'W-8BEN / W-9 Tax Form');

    // A text file renamed to .pdf fails the magic-byte check.
    await upload(taxForm, { name: 'fake.pdf', mimeType: 'application/pdf', buffer: Buffer.from('MZ this is not a pdf') });
    await expect(portal.getByTestId('flash-error')).toHaveText('Only genuine PDF, JPG or PNG files are accepted.');
    await expect(taxForm.locator('.badge')).toHaveText('Pending');

    // Expiry is mandatory for the licence even if the browser-side check is bypassed.
    const token = portal.url().match(/\/r\/([^?#]+)/)![1]!;
    const itemId = await portalItem(portal, 'Business License').locator('input[name="itemId"]').inputValue();
    const res = await portal.request.post(`/api/r/${token}/upload`, {
      multipart: { itemId, expiresOn: '', file: pdf('license.pdf') },
      maxRedirects: 0,
    });
    expect(res.status()).toBe(303);
    expect(res.headers()['location']).toContain('error=expiry_required');

    await portal.getByRole('link', { name: 'KO', exact: true }).click();
    await expect(portal).toHaveURL(new RegExp(`/r/${token.replace('.', '\\.')}$`));
    await expect(portal.locator('html')).toHaveAttribute('lang', 'ko');
    await expect(taxForm.locator('.badge')).toHaveText('제출 대기');
    await expect(taxForm.getByRole('button', { name: '업로드' })).toBeVisible();
  });

  test('forged, revoked and archived magic links show the inactive-link page (404)', async ({ page, browser }) => {
    await signup(page);
    await addRecipient(page, 'Cobalt Legal');
    const link = await createRequest(page);

    const forged = await asRecipient(browser, link.slice(0, -4) + 'AAAA');
    await expect(forged.getByTestId('portal-invalid')).toContainText('This link is not active');
    expect((await forged.request.get(link.slice(0, -4) + 'AAAA')).status()).toBe(404);

    // Regenerating revokes the old link and issues a working new one.
    await page.getByRole('button', { name: 'Regenerate link' }).click();
    await expect(page.getByTestId('flash-ok')).toContainText('A new link was generated');
    const fresh = await page.getByTestId('magic-link').inputValue();
    expect(fresh).not.toBe(link);
    await expect((await asRecipient(browser, link)).getByTestId('portal-invalid')).toBeVisible();
    await expect((await asRecipient(browser, fresh)).getByTestId('portal-item')).toHaveCount(4);

    // Archiving disables it entirely.
    await page.getByRole('button', { name: 'Archive request' }).click();
    await expect(page.getByTestId('request-state')).toHaveText('Archived');
    await expect((await asRecipient(browser, fresh)).getByTestId('portal-invalid')).toBeVisible();
  });
});

test.describe('multi-tenant isolation', () => {
  test('another workspace cannot open a request or download its files', async ({ page, browser }) => {
    await signup(page, 'Tenant A');
    await addRecipient(page, 'Shared Vendor');
    const link = await createRequest(page);
    const requestPath = new URL(page.url()).pathname;

    const portal = await asRecipient(browser, link);
    await upload(portalItem(portal, 'W-8BEN / W-9 Tax Form'), pdf('secret.pdf'));
    await page.reload();
    const fileHref = (await page.locator('a[href^="/api/files/"]').getAttribute('href'))!;

    const intruder = await (await browser.newContext()).newPage();
    await signup(intruder, 'Tenant B');
    const res = await intruder.goto(requestPath);
    expect(res?.status()).toBe(404);
    expect((await intruder.request.get(fileHref)).status()).toBe(404);
    await intruder.goto('/dashboard/requests');
    await expect(intruder.getByTestId('request-row')).toHaveCount(0);
    await intruder.goto('/dashboard/recipients');
    await expect(intruder.getByTestId('recipient-row')).toHaveCount(0);
    await intruder.goto('/dashboard/audit');
    await expect(intruder.locator('[data-action="document.uploaded"]')).toHaveCount(0);
  });
});

test.describe('plans and billing', () => {
  test('Free plan limits, gated features and the billing page', async ({ page, request }) => {
    await signup(page);

    for (const company of ['One', 'Two', 'Three']) await addRecipient(page, company);
    await expect(page.getByTestId('recipient-usage')).toContainText('3 / 3');
    await addRecipient(page, 'Four');
    await expect(page.getByTestId('flash-error')).toContainText('recipient limit');
    await expect(page.getByTestId('recipient-row')).toHaveCount(3);

    for (let i = 0; i < 3; i++) await createRequest(page);
    await page.goto('/dashboard/requests');
    await expect(page.getByTestId('request-usage')).toContainText('3 / 3');
    await page.getByRole('button', { name: 'Create request & send link' }).click();
    await expect(page.getByTestId('flash-error')).toContainText('active request limit');
    await expect(page.getByTestId('request-row')).toHaveCount(3);

    // Pro / Business features are locked on Free, in the UI and on the API.
    await page.goto('/dashboard/expiry');
    await expect(page.getByTestId('expiry-locked')).toBeVisible();
    expect((await page.request.get('/api/export/expiry')).status()).toBe(403);
    await page.goto('/dashboard/audit');
    await expect(page.getByTestId('audit-export-locked')).toBeVisible();
    expect((await page.request.get('/api/export/audit')).status()).toBe(403);
    await page.goto('/dashboard/settings');
    await expect(page.getByTestId('branding-locked')).toBeVisible();
    expect((await request.get('/api/export/audit')).status()).toBe(401);

    // Billing page: current plan, upgrade buttons, customer portal and legal links.
    await page.goto('/dashboard/billing');
    await expect(page.getByTestId('current-plan')).toHaveText('Free');
    await expect(page.getByTestId('billing-portal')).toHaveAttribute('href', 'https://www.creem.io/my-orders/login');
    const legal = page.getByTestId('billing-legal');
    await expect(legal.getByRole('link', { name: 'Terms of Service' })).toHaveAttribute('href', '/terms');
    await expect(legal.getByRole('link', { name: 'Privacy Policy' })).toHaveAttribute('href', '/privacy');
    await expect(legal.getByRole('link', { name: 'Refund Policy' })).toHaveAttribute('href', '/refund');
    await expect(page.getByRole('button', { name: 'Upgrade to Business' })).toBeEnabled();

    // The Creem API is unreachable in E2E: checkout must fail gracefully, not crash.
    await page.getByRole('button', { name: 'Upgrade to Pro' }).click();
    await expect(page.getByTestId('flash-error')).toHaveText('We could not start the checkout. Please try again in a moment.');
    await expect(page.getByTestId('current-plan')).toHaveText('Free');
  });

  test('billing webhook rejects unsigned requests', async ({ request }) => {
    const body = JSON.stringify({ id: 'evt_e2e', eventType: 'checkout.completed', object: {} });
    expect((await request.post('/api/webhooks/billing', { data: body, headers: { 'content-type': 'application/json' } })).status()).toBe(401);
    expect((await request.post('/api/webhooks/billing', { data: body, headers: { 'content-type': 'application/json', 'creem-signature': 'f'.repeat(64) } })).status()).toBe(401);
  });
});
