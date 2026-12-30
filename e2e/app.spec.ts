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

type Lang = 'en' | 'ko' | 'ja' | 'es';

/** Picks a language in the header dropdown and waits for the page to re-render in it. */
async function switchLang(page: Page, lang: Lang): Promise<void> {
  await page.getByTestId('lang-select').selectOption(lang);
  await expect(page.locator('html')).toHaveAttribute('lang', lang);
  await expect(page.getByTestId('lang-select')).toHaveValue(lang);
}

const langCookie = async (page: Page) => (await page.context().cookies()).find((c) => c.name === 'lang')?.value;
const langStored = (page: Page) => page.evaluate(() => window.localStorage.getItem('lang'));

/** The page must not scroll sideways and the language menu must sit fully inside the viewport, on the right. */
async function expectFitsViewport(page: Page): Promise<void> {
  const { scrollWidth, clientWidth } = await page.evaluate(() => ({ scrollWidth: document.documentElement.scrollWidth, clientWidth: document.documentElement.clientWidth }));
  expect(scrollWidth, `horizontal overflow on ${page.url()}`).toBeLessThanOrEqual(clientWidth);
  const box = (await page.getByTestId('lang-select').boundingBox())!;
  expect(box.x).toBeGreaterThanOrEqual(0);
  expect(box.x + box.width).toBeLessThanOrEqual(clientWidth);
  expect(box.x + box.width / 2).toBeGreaterThan(clientWidth / 2);
}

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

  test('landing page is English by default; EN → KO → JA → ES switches instantly, keeps the URL and survives reloads', async ({ page }) => {
    await page.goto('/');
    await expect(page.locator('html')).toHaveAttribute('lang', 'en');
    await expect(page.getByRole('heading', { level: 1 })).toContainText('Stop chasing paperwork');
    await expect(page.getByTestId('lang-select')).toHaveValue('en');
    await expect(page.getByTestId('lang-select').locator('option')).toHaveText(['English', '한국어', '日本語', 'Español']);
    expect(await langCookie(page)).toBeUndefined(); // nothing stored before a choice is made

    const expected: [Lang, string, string, string][] = [
      ['ko', '서류 독촉은 그만', '무료로 시작', '/월'],
      ['ja', '書類の催促はもう終わり', '無料で始める', '/月'],
      ['es', 'Deje de perseguir el papeleo', 'Empezar gratis', '/mes'],
    ];
    for (const [lang, hero, cta, perMonth] of expected) {
      await switchLang(page, lang);
      await expect(page).toHaveURL(/\/$/); // no /ko/, /ja/, /es/ prefix
      await expect(page.getByRole('heading', { level: 1 })).toContainText(hero);
      await expect(page.locator('.site-header').getByRole('link', { name: cta })).toBeVisible();
      // Prices stay in dollars in every language.
      await expect(page.locator('[data-plan="free"]')).toContainText('$0');
      await expect(page.locator('[data-plan="pro"]')).toContainText(`$49${perMonth}`);
      await expect(page.locator('[data-plan="business"]')).toContainText(`$99${perMonth}`);
      expect(await langCookie(page)).toBe(lang);
      expect(await langStored(page)).toBe(lang);

      await page.reload();
      await expect(page.locator('html')).toHaveAttribute('lang', lang);
      await expect(page.getByRole('heading', { level: 1 })).toContainText(hero);
      await expect(page.getByTestId('lang-select')).toHaveValue(lang);
    }

    // The choice follows the visitor to other pages.
    await page.goto('/login');
    await expect(page.getByRole('heading', { level: 1 })).toHaveText('Inicie sesión en DocCollect');
    await page.goto('/signup');
    await expect(page.getByRole('button', { name: 'Crear espacio de trabajo' })).toBeVisible();
    await switchLang(page, 'en');
    await expect(page.getByRole('button', { name: 'Create workspace' })).toBeVisible();
  });

  test('localStorage restores the language when the cookie is gone', async ({ page }) => {
    await page.goto('/');
    await switchLang(page, 'ja');
    await page.context().clearCookies();
    await page.goto('/login');
    await expect(page.locator('html')).toHaveAttribute('lang', 'ja');
    await expect(page.getByRole('heading', { level: 1 })).toHaveText('DocCollect にログイン');
    expect(await langCookie(page)).toBe('ja');
  });

  test('legal pages keep the English original in Japanese and Spanish', async ({ page }) => {
    await page.goto('/');
    for (const lang of ['ja', 'es'] as const) {
      await switchLang(page, lang);
      await page.goto('/refund');
      await expect(page.getByRole('heading', { level: 1, name: 'Refund Policy' })).toBeVisible();
      await page.goto('/');
    }
    // Korean keeps its existing rendition; switching back on the page itself stays on the page.
    await switchLang(page, 'ko');
    await page.goto('/refund');
    await expect(page.getByRole('heading', { level: 1, name: '환불정책' })).toBeVisible();
    await switchLang(page, 'en');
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

  test('portal rejects disguised files and missing expiry dates, and works in every language', async ({ page, browser }) => {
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

    // The recipient switches language on the portal itself; the magic link stays the same.
    const portalTexts: [Lang, string, string][] = [
      ['ko', '제출 대기', '업로드'],
      ['ja', '未提出', 'アップロード'],
      ['es', 'Pendiente', 'Subir'],
    ];
    for (const [lang, badge, button] of portalTexts) {
      await switchLang(portal, lang);
      await expect(portal).toHaveURL(new RegExp(`/r/${token.replace('.', '\\.')}`));
      await expect(taxForm.locator('.badge')).toHaveText(badge);
      await expect(taxForm.getByRole('button', { name: button, exact: true })).toBeVisible();
    }
    await portal.reload();
    await expect(portal.locator('html')).toHaveAttribute('lang', 'es');
    // Uploading still works in the selected language, with a translated confirmation.
    await upload(taxForm, pdf('w8ben.pdf'));
    await expect(portal.getByTestId('flash-ok')).toHaveText('Archivo recibido. ¡Gracias!');
    await expect(taxForm.locator('.badge')).toHaveText('Subido');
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

const LANGS: Lang[] = ['en', 'ko', 'ja', 'es'];

test.describe('languages across the app', () => {
  test('dashboard switches EN → KO → JA → ES in place and keeps the choice after reload and navigation', async ({ page }) => {
    await signup(page);
    const texts: [Lang, string, string, string][] = [
      ['ko', '개요', '서류 요청', '로그아웃'],
      ['ja', '概要', '書類リクエスト', 'ログアウト'],
      ['es', 'Resumen', 'Solicitudes', 'Cerrar sesión'],
    ];
    for (const [lang, overview, requests, logout] of texts) {
      await switchLang(page, lang);
      await expect(page).toHaveURL(/\/dashboard$/);
      await expect(page.getByRole('heading', { level: 1 })).toHaveText(overview);
      await expect(page.getByRole('button', { name: logout })).toBeVisible();
      await page.reload();
      await expect(page.locator('html')).toHaveAttribute('lang', lang);
      await expect(page.getByRole('heading', { level: 1 })).toHaveText(overview);
      await page.locator('.side').getByRole('link', { name: requests, exact: true }).click();
      await expect(page.getByRole('heading', { level: 1 })).toHaveText(requests);
      await page.goto('/dashboard');
    }

    // Every dashboard screen is translated, and the session survived the switches.
    const spanish: [string, string][] = [
      ['/dashboard/recipients', 'Destinatarios'],
      ['/dashboard/templates', 'Plantillas'],
      ['/dashboard/expiry', 'Control de vencimientos'],
      ['/dashboard/audit', 'Registro de auditoría'],
      ['/dashboard/billing', 'Facturación'],
      ['/dashboard/settings', 'Configuración'],
    ];
    for (const [path, title] of spanish) {
      await page.goto(path);
      await expect(page.getByRole('heading', { level: 1 })).toHaveText(title);
    }
    await expect(page.getByTestId('plan-badge')).toHaveText('Free');
    await page.goto('/dashboard/billing');
    await expect(page.locator('[data-plan="pro"]')).toContainText('$49/mes');
    await expect(page.locator('[data-plan="business"]')).toContainText('$99/mes');
  });

  test('a workspace created in Japanese gets Japanese starter templates', async ({ page }) => {
    await page.goto('/signup');
    await switchLang(page, 'ja');
    await page.getByLabel('お名前').fill('田中 花子');
    await page.getByLabel('会社名 / ワークスペース名').fill('海印物流');
    await page.getByLabel('仕事用メールアドレス').fill(`owner-${unique()}@example.com`);
    await page.getByLabel('パスワード').fill(PASSWORD);
    await page.getByRole('button', { name: 'ワークスペースを作成' }).click();
    await expect(page).toHaveURL(/\/dashboard$/);
    await page.goto('/dashboard/templates');
    await expect(page.getByText('取引先オンボーディング (Vendor Onboarding)')).toBeVisible();
  });
});

test.describe('mobile (375px)', () => {
  const viewport = { width: 375, height: 740 };
  test.use({ viewport });

  test('no horizontal overflow and the language menu stays in the header, top right, in all four languages', async ({ page, browser }) => {
    for (const path of ['/', '/login', '/signup']) {
      await page.goto(path);
      for (const lang of LANGS) {
        await switchLang(page, lang);
        await expectFitsViewport(page);
      }
    }

    await switchLang(page, 'en');
    await signup(page, 'Haein Logistics International Co.');
    await addRecipient(page, 'Borealis Freight');
    const link = await createRequest(page);
    for (const path of ['/dashboard', '/dashboard/requests', '/dashboard/expiry', '/dashboard/billing']) {
      await page.goto(path);
      for (const lang of LANGS) {
        await switchLang(page, lang);
        await expectFitsViewport(page);
      }
    }
    await page.reload();
    await expect(page.locator('html')).toHaveAttribute('lang', 'es');

    const portal = await (await browser.newContext({ viewport })).newPage();
    await portal.goto(link);
    for (const lang of LANGS) {
      await switchLang(portal, lang);
      await expectFitsViewport(portal);
    }
    await portal.reload();
    await expect(portal.locator('html')).toHaveAttribute('lang', 'es');
    await expect(portal.getByTestId('lang-select')).toHaveValue('es');
  });
});

test.describe('social sign-in and input hints', () => {
  const social: Record<Lang, string[]> = {
    en: ['Continue with Google', 'Continue with Microsoft', 'Continue with GitHub', 'Continue with Kakao'],
    ko: ['카카오로 계속하기', 'Google로 계속하기', 'Microsoft로 계속하기', 'GitHub로 계속하기'],
    ja: ['Googleで続ける', 'Microsoftで続ける', 'GitHubで続ける', 'カカオで続ける'],
    es: ['Continuar con Google', 'Continuar con Microsoft', 'Continuar con GitHub', 'Continuar con Kakao'],
  };
  // [name, workspace, email, password, login password]
  const hints: Record<Lang, [string, string, string, string, string]> = {
    en: ['Jane Doe', 'Acme Inc.', 'name@company.com', 'At least 8 characters', 'Enter your password'],
    ko: ['홍길동', '(주)오토덱', 'name@company.com', '8자 이상 입력', '비밀번호 입력'],
    ja: ['山田 太郎', '株式会社オートデック', 'name@company.com', '8文字以上で入力', 'パスワードを入力'],
    es: ['María García', 'Autodeck S.L.', 'nombre@empresa.com', 'Mínimo 8 caracteres', 'Introduzca su contraseña'],
  };

  test('login and signup show the four social buttons above the form, and placeholders, in every language', async ({ page }) => {
    for (const path of ['/login', '/signup']) {
      await page.goto(path);
      for (const lang of LANGS) {
        await switchLang(page, lang);
        const buttons = page.getByTestId('social-buttons').locator('a');
        await expect(buttons).toHaveText(social[lang]);
        // Kakao leads only for Korean visitors.
        await expect(buttons.first()).toHaveAttribute('data-provider', lang === 'ko' ? 'kakao' : 'google');
        await expect(page.locator('.btn-kakao')).toHaveCSS('background-color', 'rgb(254, 229, 0)');
        await expect(page.locator('.btn-kakao')).toHaveAttribute('href', '/api/auth/oauth/kakao');
        // The buttons sit above the email form.
        const socialBox = (await page.getByTestId('social-buttons').boundingBox())!;
        const emailBox = (await page.locator('#email').boundingBox())!;
        expect(socialBox.y + socialBox.height).toBeLessThan(emailBox.y);

        const [name, workspace, email, password, loginPassword] = hints[lang];
        await expect(page.locator('#email')).toHaveAttribute('placeholder', email);
        if (path === '/signup') {
          await expect(page.locator('#name')).toHaveAttribute('placeholder', name);
          await expect(page.locator('#workspaceName')).toHaveAttribute('placeholder', workspace);
          await expect(page.locator('#password')).toHaveAttribute('placeholder', password);
        } else {
          await expect(page.locator('#password')).toHaveAttribute('placeholder', loginPassword);
        }
      }
    }
  });

  test('a social button starts the provider flow with a CSRF state; a forged callback is refused', async ({ page, request }) => {
    for (const [provider, host] of [
      ['google', 'https://accounts.google.com/'],
      ['microsoft', 'https://login.microsoftonline.com/common/'],
      ['github', 'https://github.com/login/oauth/authorize'],
      ['kakao', 'https://kauth.kakao.com/oauth/authorize'],
    ] as const) {
      const res = await request.get(`/api/auth/oauth/${provider}`, { maxRedirects: 0 });
      expect(res.status()).toBe(302);
      const location = new URL(res.headers()['location']!);
      expect(location.href.startsWith(host)).toBe(true);
      expect(location.searchParams.get('client_id')).toBe(`e2e-${provider}-id`);
      expect(location.searchParams.get('redirect_uri')).toBe(`http://localhost:${new URL(res.url()).port}/api/auth/oauth/${provider}/callback`);
      const state = location.searchParams.get('state')!;
      expect(res.headers()['set-cookie']).toContain(`dc_oauth=${provider}.${state}.`);
      expect(res.headers()['set-cookie']).toMatch(/HttpOnly; SameSite=Lax/);
    }

    // A callback this browser never started (no matching state cookie) must not sign anyone in.
    await page.goto('/api/auth/oauth/google/callback?code=stolen&state=attacker');
    await expect(page).toHaveURL(/\/login\?error=oauth_state$/);
    await expect(page.getByTestId('flash-error')).toHaveText('The sign-in session expired or did not start in this browser. Please try again.');
    await page.goto('/dashboard');
    await expect(page).toHaveURL(/\/login$/);
    expect((await request.get('/api/auth/oauth/facebook', { maxRedirects: 0 })).headers()['location']).toBe('/login?error=oauth_failed');
  });

  test('choosing a paid plan on the landing page leads through sign-up or log-in to billing', async ({ page }) => {
    await page.goto('/');
    await page.locator('[data-plan="free"]').getByRole('link').click();
    await expect(page).toHaveURL(/\/signup$/);
    await page.goto('/');
    await page.locator('[data-plan="pro"]').getByRole('link', { name: 'Choose Pro' }).click();
    await expect(page).toHaveURL(/\/signup\?plan=pro$/);
    // The plan rides along with the social buttons and the cross-link to the login page.
    await expect(page.locator('.btn-google')).toHaveAttribute('href', '/api/auth/oauth/google?plan=pro');
    await expect(page.getByRole('link', { name: 'Log in' }).last()).toHaveAttribute('href', '/login?plan=pro');

    const email = `owner-${unique()}@example.com`;
    await page.getByLabel('Your name').fill('Dana Kim');
    await page.getByLabel('Company / workspace name').fill('Haein Logistics');
    await page.getByLabel('Work email').fill(email);
    await page.getByLabel('Password').fill(PASSWORD);
    await page.getByRole('button', { name: 'Create workspace' }).click();
    await expect(page).toHaveURL(/\/dashboard\/billing\?plan=pro$/);
    const pick = page.getByTestId('plan-pick');
    await expect(pick.getByRole('heading')).toHaveText('You chose the Pro plan');
    await expect(pick.getByRole('button')).toHaveText('Upgrade to Pro · $49/month');
    await expect(page.locator('[data-plan="pro"]')).toHaveClass(/plan-selected/);
    await expect(page.getByTestId('current-plan')).toHaveText('Free');

    // Returning customers: the same hand-off through the login form.
    await page.getByRole('button', { name: 'Log out' }).click();
    await page.goto('/login?plan=business');
    await page.getByLabel('Work email').fill(email);
    await page.getByLabel('Password').fill(PASSWORD);
    await page.getByRole('button', { name: 'Log in' }).click();
    await expect(page).toHaveURL(/\/dashboard\/billing\?plan=business$/);
    await expect(page.getByTestId('plan-pick').getByRole('heading')).toHaveText('You chose the Business plan');
    // Already signed in: the pricing link skips the form entirely. Unknown plans are ignored.
    await page.goto('/signup?plan=pro');
    await expect(page).toHaveURL(/\/dashboard\/billing\?plan=pro$/);
    await page.goto('/dashboard/billing?plan=enterprise');
    await expect(page.getByTestId('plan-pick')).toHaveCount(0);
  });

  test('dashboard forms carry translated placeholders', async ({ page }) => {
    await signup(page);
    await addRecipient(page, 'Borealis Freight'); // the request form only appears once a recipient exists
    await switchLang(page, 'ko');
    await page.goto('/dashboard/recipients');
    await expect(page.locator('#companyName')).toHaveAttribute('placeholder', '(주)보레알리스물류');
    await expect(page.locator('#contactName')).toHaveAttribute('placeholder', '김담당');
    await expect(page.locator('#email')).toHaveAttribute('placeholder', 'contact@vendor.co.kr');
    await page.goto('/dashboard/templates');
    await expect(page.locator('#name')).toHaveAttribute('placeholder', '거래처 온보딩');
    await expect(page.locator('#description')).toHaveAttribute('placeholder', '신규 거래처에 요청하는 서류');
    await page.goto('/dashboard/requests');
    await expect(page.locator('#title')).toHaveAttribute('placeholder', '비워 두면 템플릿 이름을 사용합니다');
    await switchLang(page, 'es');
    await page.goto('/dashboard/templates');
    await expect(page.locator('#name')).toHaveAttribute('placeholder', 'Alta de proveedores');
  });
});

test.describe('layout polish', () => {
  const sheetTransform = (page: Page) => page.locator('.sheet').evaluate((el) => getComputedStyle(el).transform);

  test('the sample document card on the landing page is level on desktop', async ({ page }) => {
    await page.goto('/');
    await expect(page.locator('.sheet')).toContainText('W-8BEN Tax Form');
    expect(await sheetTransform(page)).toBe('none');
  });

  test.describe('mobile (375px)', () => {
    test.use({ viewport: { width: 375, height: 740 } });

    test('the sample card is level and footer labels such as "주소" stay on one line, with no overflow', async ({ page }) => {
      await page.goto('/');
      expect(await sheetTransform(page)).toBe('none');
      for (const lang of LANGS) {
        await switchLang(page, lang);
        await expectFitsViewport(page);
        const labels = page.locator('.site-footer dt');
        await expect(labels).toHaveCount(5);
        // The label's text occupies exactly one line box (the <dt> itself stretches to its row's height), unclipped.
        const metrics = await labels.evaluateAll((els) =>
          els.map((el) => {
            const range = document.createRange();
            range.selectNodeContents(el);
            const tops = new Set(Array.from(range.getClientRects(), (r) => Math.round(r.top)));
            return { text: el.textContent, lines: tops.size, textWidth: range.getBoundingClientRect().width, width: el.getBoundingClientRect().width };
          }),
        );
        for (const m of metrics) {
          expect(m.lines, `"${m.text}" (${lang}) wraps`).toBe(1);
          expect(m.textWidth, `"${m.text}" (${lang}) is clipped`).toBeLessThanOrEqual(m.width + 0.5);
        }
        if (lang === 'ko') await expect(labels.nth(3)).toHaveText('주소');
      }
      // The pages that gained social buttons still fit a phone in every language.
      for (const path of ['/login', '/signup?plan=pro']) {
        await page.goto(path);
        for (const lang of LANGS) {
          await switchLang(page, lang);
          await expectFitsViewport(page);
          await expect(page.getByTestId('social-buttons').locator('a')).toHaveCount(4);
        }
      }
    });
  });
});

test.describe('dashboard onboarding', () => {
  const copy: [Lang, { newRequest: string; first: string; sample: string; intro: RegExp; steps: string[]; activity: string }][] = [
    ['en', { newRequest: '+ New request', first: '+ Create your first request', sample: 'Try it with a sample request', intro: /^Send customers or vendors a link/, steps: ['Add a recipient', 'Send a request link', 'Review and approve'], activity: 'Activity' }],
    ['ko', { newRequest: '+ 새 요청 만들기', first: '+ 첫 서류 요청 만들기', sample: '샘플 요청으로 체험해 보기', intro: /^고객이나 거래처에 필요한 서류 목록 링크를 보내면/, steps: ['수신자·거래처 등록', '서류 요청 링크 발송', '업로드된 서류 검토·승인'], activity: '활동 기록' }],
    ['ja', { newRequest: '+ 新しいリクエストを作成', first: '+ 最初の書類リクエストを作成', sample: 'サンプルリクエストで試してみる', intro: /^お客様や取引先に必要書類リストのリンクを送るだけで/, steps: ['取引先を登録', '書類リクエストのリンクを送信', 'アップロードされた書類を審査・承認'], activity: 'アクティビティ' }],
    ['es', { newRequest: '+ Nueva solicitud', first: '+ Crear mi primera solicitud', sample: 'Probar con una solicitud de ejemplo', intro: /^Envíe a sus clientes o proveedores un enlace/, steps: ['Registre un destinatario', 'Envíe el enlace de solicitud', 'Revise y apruebe'], activity: 'Actividad' }],
  ];

  test('a new workspace sees the guide right under the header, in every language, with a plain "Activity" menu', async ({ page }) => {
    await signup(page);
    for (const [lang, t] of copy) {
      await switchLang(page, lang);
      await expect(page.getByTestId('new-request')).toHaveText(t.newRequest);
      await expect(page.getByTestId('new-request')).toHaveAttribute('href', '/dashboard/requests');

      const guide = page.getByTestId('onboarding');
      await expect(guide.locator('.onboard-intro')).toHaveText(t.intro);
      const steps = guide.getByTestId('onboard-step');
      await expect(steps).toHaveCount(3);
      for (const [i, title] of t.steps.entries()) await expect(steps.nth(i).locator('strong')).toHaveText(title);
      expect(await steps.evaluateAll((els) => els.map((el) => el.getAttribute('href')))).toEqual(['/dashboard/recipients', '/dashboard/requests', '#review']);
      await expect(guide.getByTestId('onboard-first')).toHaveText(t.first);
      await expect(guide.getByTestId('onboard-first')).toHaveAttribute('href', '/dashboard/requests');
      await expect(guide.getByTestId('onboard-sample')).toHaveText(t.sample);

      await expect(page.locator('.side nav a[href="/dashboard/audit"]')).toHaveText(t.activity);
    }

    // The guide is the first thing below the header: above the (still empty) number cards.
    const guideY = (await page.getByTestId('onboarding').boundingBox())!.y;
    expect(guideY).toBeLessThan((await page.locator('.stats').boundingBox())!.y);
    expect(guideY).toBeGreaterThan((await page.getByRole('heading', { level: 1 }).boundingBox())!.y);

    // Step 1 leads to recipients; once anything exists the guide steps aside but the button stays.
    await switchLang(page, 'en');
    await page.getByTestId('onboard-step').first().click();
    await expect(page).toHaveURL(/\/dashboard\/recipients$/);
    await addRecipient(page, 'Borealis Freight');
    await page.goto('/dashboard');
    await expect(page.getByTestId('onboarding')).toHaveCount(0);
    await expect(page.getByTestId('new-request')).toBeVisible();
    await expect(page.getByTestId('stat-completion')).toHaveText('0%');
  });

  test('"Try it with a sample request" creates an example in one click and previews the customer upload page', async ({ page }) => {
    const email = await signup(page);
    await page.getByTestId('onboard-sample').click();
    await expect(page).toHaveURL(/\/dashboard\/requests\/[\w-]{22}\?ok=sample$/);
    await expect(page.getByTestId('flash-ok')).toContainText('Sample request created');
    await expect(page.locator('.page-head')).toContainText(`Sample Company (example) · Dana Kim · ${email}`);

    const link = await page.getByTestId('magic-link').inputValue();
    const preview = page.getByTestId('portal-preview');
    expect(link.endsWith((await preview.getAttribute('href'))!)).toBe(true);
    const [portal] = await Promise.all([page.waitForEvent('popup'), preview.click()]);
    await expect(portal).toHaveURL(/\/r\/[\w-]{22}\.[\w-]{43}$/);
    await expect(portal.getByTestId('portal-item')).toHaveCount(4);
    await upload(portalItem(portal, 'W-8BEN / W-9 Tax Form'), pdf('w8ben.pdf'));
    await portal.close();

    // Exactly one recipient and one request were created; the dashboard now shows work instead of the guide.
    await page.goto('/dashboard/recipients');
    await expect(page.locator('tbody tr')).toHaveCount(1);
    await expect(page.getByTestId('recipient-usage')).toContainText('1 / 3');
    await page.goto('/dashboard/requests');
    await expect(page.getByTestId('request-usage')).toContainText('1 / 3');
    await page.goto('/dashboard');
    await expect(page.getByTestId('onboarding')).toHaveCount(0);
    await expect(page.getByTestId('new-request')).toBeVisible();
    await expect(page.getByTestId('review-row')).toHaveCount(1);
  });

  test.describe('on a phone', () => {
    test.use({ viewport: { width: 375, height: 740 } });

    test('the guide and the sample request page fit 375px in all four languages', async ({ page }) => {
      await signup(page, 'Haein Logistics International Co.');
      for (const lang of LANGS) {
        await switchLang(page, lang);
        await expect(page.getByTestId('onboarding')).toBeVisible();
        await expectFitsViewport(page);
      }
      await page.getByTestId('onboard-sample').click();
      await expect(page).toHaveURL(/\?ok=sample$/);
      for (const lang of LANGS) {
        await switchLang(page, lang);
        await expect(page.getByTestId('portal-preview')).toBeVisible();
        await expectFitsViewport(page);
      }
    });
  });
});

test.describe('user guide and support', () => {
  const copy: [Lang, { guide: string; contact: string; help: string; tipsTitle: string; more: string; terms: string[]; steps: string[]; faqFirst: string; legal: string[]; overviewTip: RegExp; requestsTip: RegExp }][] = [
    ['en', { guide: 'User guide', contact: 'Contact support', help: 'Help', tipsTitle: 'Tips for this page', more: 'See the full user guide →', terms: ['Collection request link', 'Required checklist', 'Approve / request a fix'], steps: ['Choose a request template', 'Set the required documents', 'Send the link to your customer', 'Check and approve submissions'], faqFirst: 'Do my customers need to create an account?', legal: ['Terms of Service', 'Privacy Policy', 'Refund Policy'], overviewTip: /^The number cards/, requestsTip: /^Pick a recipient and a template/ }],
    ['ko', { guide: '이용 가이드', contact: '문의하기', help: '도움말', tipsTitle: '이 화면 도움말', more: '전체 이용 가이드 보기 →', terms: ['수집 요청 링크', '필수 체크리스트', '제출 승인 / 보완 요청'], steps: ['요청 템플릿 선택', '필수 서류 항목 지정', '고객에게 링크 발송', '제출 확인·승인'], faqFirst: '고객도 회원가입을 해야 하나요?', legal: ['이용약관', '개인정보처리방침', '환불정책'], overviewTip: /^숫자 카드는/, requestsTip: /^거래처와 템플릿을 고르면/ }],
    ['ja', { guide: 'ご利用ガイド', contact: 'お問い合わせ', help: 'ヘルプ', tipsTitle: 'この画面のヒント', more: 'ご利用ガイドをすべて見る →', terms: ['収集リクエストリンク', '必須チェックリスト', '提出の承認/修正依頼'], steps: ['リクエストのテンプレートを選ぶ', '必須の書類項目を指定する', 'お客様にリンクを送る', '提出を確認して承認する'], faqFirst: 'お客様もアカウント登録が必要ですか?', legal: [], overviewTip: /^数字のカードは/, requestsTip: /^取引先とテンプレートを選ぶと/ }],
    ['es', { guide: 'Guía de uso', contact: 'Contactar con soporte', help: 'Ayuda', tipsTitle: 'Consejos para esta página', more: 'Ver la guía de uso completa →', terms: ['Enlace de solicitud de recopilación', 'Lista de documentos obligatorios', 'Aprobar / pedir una corrección'], steps: ['Elija una plantilla de solicitud', 'Defina los documentos obligatorios', 'Envíe el enlace a su cliente', 'Compruebe y apruebe las entregas'], faqFirst: '¿Mis clientes tienen que crear una cuenta?', legal: [], overviewTip: /^Las tarjetas resumen/, requestsTip: /^Elija un destinatario y una plantilla/ }],
  ];

  // One workspace for the whole group: sign-ups are rate limited per IP, log-ins have their own allowance.
  let account: string | undefined;
  async function enter(page: Page): Promise<void> {
    if (!account) {
      account = await signup(page, 'Haein Logistics International Co.');
      return;
    }
    await page.goto('/login');
    await page.getByLabel('Work email').fill(account);
    await page.getByLabel('Password').fill(PASSWORD);
    await page.getByRole('button', { name: 'Log in' }).click();
    await expect(page).toHaveURL(/\/dashboard$/);
  }

  test('sidebar support area: guide link, contact modal with the support address, and legal links', async ({ page }) => {
    await enter(page);
    const support = page.getByTestId('side-support');
    for (const [lang, t] of copy) {
      await switchLang(page, lang);
      await expect(support.getByTestId('nav-guide')).toHaveText(t.guide);
      await expect(support.getByTestId('nav-guide')).toHaveAttribute('href', '/dashboard/guide');
      await expect(support.getByTestId('contact-open')).toHaveText(t.contact);
      if (t.legal.length) await expect(page.getByTestId('side-legal').locator('a')).toHaveText(t.legal);
    }
    expect(await page.getByTestId('side-legal').locator('a').evaluateAll((els) => els.map((el) => el.getAttribute('href')))).toEqual(['/terms', '/privacy', '/refund']);
    // The support block sits under the main menu, separated by a line.
    expect((await support.boundingBox())!.y).toBeGreaterThan((await page.locator('.side nav a[href="/dashboard/settings"]').boundingBox())!.y);
    expect(await support.evaluate((el) => getComputedStyle(el).borderTopWidth)).toBe('1px');

    await switchLang(page, 'ko');
    const modal = page.getByTestId('contact-modal');
    await expect(modal).toBeHidden();
    await support.getByTestId('contact-open').click();
    await expect(modal).toBeVisible();
    await expect(modal.getByRole('heading')).toHaveText('문의하기');
    await expect(modal.getByTestId('contact-email')).toHaveText('support@aiautodeck.com');
    await expect(modal.getByTestId('contact-email')).toHaveAttribute('href', 'mailto:support@aiautodeck.com');
    // The modal lives inside the sidebar, but its buttons keep the normal button colours (readable text).
    const mailButton = modal.getByRole('link', { name: '메일 앱 열기' });
    await expect(mailButton).toHaveAttribute('href', 'mailto:support@aiautodeck.com');
    expect(await mailButton.evaluate((el) => getComputedStyle(el).color)).toBe('rgb(255, 255, 255)');
    await modal.getByTestId('contact-close').click();
    await expect(modal).toBeHidden();
    await support.getByTestId('contact-open').click();
    await page.keyboard.press('Escape');
    await expect(modal).toBeHidden();

    await support.getByTestId('nav-guide').click();
    await expect(page).toHaveURL(/\/dashboard\/guide$/);
    await expect(page.getByRole('heading', { level: 1 })).toHaveText('이용 가이드');
  });

  test('"? Help" shows three tips for the current page and links to the full guide', async ({ page }) => {
    await enter(page);
    const button = page.getByTestId('help-button');
    const panel = page.getByTestId('help-panel');
    for (const [lang, t] of copy) {
      await switchLang(page, lang);
      await expect(button).toHaveText(`?${t.help}`);
      await expect(button).toHaveAttribute('aria-expanded', 'false');
      await button.click();
      await expect(panel).toHaveAttribute('data-topic', 'overview');
      await expect(panel.getByRole('heading')).toHaveText(t.tipsTitle);
      await expect(panel.getByTestId('help-tip')).toHaveCount(3);
      await expect(panel.getByTestId('help-tip').first()).toHaveText(t.overviewTip);
      await expect(panel.getByTestId('help-more')).toHaveText(t.more);
      await page.keyboard.press('Escape');
      await expect(panel).toHaveCount(0);

      await page.goto('/dashboard/requests');
      await button.click();
      await expect(panel).toHaveAttribute('data-topic', 'requests');
      await expect(panel.getByTestId('help-tip').first()).toHaveText(t.requestsTip);
      await page.goto('/dashboard');
    }

    // Each screen has its own tips; clicking elsewhere closes the panel; the link opens the guide.
    await switchLang(page, 'en');
    const topics: [string, string][] = [
      ['/dashboard/recipients', 'recipients'],
      ['/dashboard/templates', 'templates'],
      ['/dashboard/expiry', 'expiry'],
      ['/dashboard/audit', 'audit'],
      ['/dashboard/billing', 'billing'],
      ['/dashboard/settings', 'settings'],
      ['/dashboard/guide', 'guide'],
    ];
    const seen = new Set<string>();
    for (const [path, topic] of topics) {
      await page.goto(path);
      await button.click();
      await expect(panel).toHaveAttribute('data-topic', topic);
      await expect(panel.getByTestId('help-tip')).toHaveCount(3);
      seen.add((await panel.getByTestId('help-tip').first().textContent())!);
    }
    expect(seen.size).toBe(topics.length);
    await page.getByRole('heading', { level: 1 }).click();
    await expect(panel).toHaveCount(0);

    await addRecipient(page, 'Borealis Freight');
    await createRequest(page);
    await button.click();
    await expect(panel).toHaveAttribute('data-topic', 'request');
    await expect(panel.getByTestId('help-tip').first()).toContainText('Preview upload page');
    await panel.getByTestId('help-more').click();
    await expect(page).toHaveURL(/\/dashboard\/guide$/);
    await expect(panel).toHaveCount(0);
  });

  test('/dashboard/guide has the four sections in every language, with working shortcuts', async ({ page }) => {
    await enter(page);
    await page.goto('/dashboard/guide');
    for (const [lang, t] of copy) {
      await switchLang(page, lang);
      await expect(page.getByRole('heading', { level: 1 })).toHaveText(t.guide);
      await expect(page.getByTestId('guide-terms').locator('dt')).toHaveText(t.terms);
      await expect(page.getByTestId('guide-step').locator('strong')).toHaveText(t.steps);
      await expect(page.getByTestId('guide-go')).toHaveCount(4);
      await expect(page.getByTestId('guide-mock')).toContainText('Haein Logistics');
      const faq = page.getByTestId('guide-faq-item');
      await expect(faq).toHaveCount(5);
      await expect(faq.first().locator('summary')).toHaveText(t.faqFirst);
      await expect(page.getByTestId('guide-faq').getByTestId('contact-open')).toHaveText(t.contact);
    }

    await switchLang(page, 'en');
    await expect(page.getByTestId('guide-preview')).toContainText('sees the checklist and uploads files without signing up');
    // Answers open on click and say what the product really does.
    const faq = page.getByTestId('guide-faq-item');
    await expect(faq.nth(0).locator('p')).toBeHidden();
    await faq.nth(0).locator('summary').click();
    await expect(faq.nth(0).locator('p')).toContainText('No.');
    await faq.nth(4).locator('summary').click();
    await expect(faq.nth(4).locator('p')).toContainText('Pro ($49/month)');
    await expect(faq.nth(4).locator('p')).toContainText('Business ($99/month)');

    // Shortcuts: templates → the first template → requests → the review queue.
    const hrefs = await page.getByTestId('guide-go').evaluateAll((els) => els.map((el) => el.getAttribute('href')));
    expect(hrefs[0]).toBe('/dashboard/templates');
    expect(hrefs[1]).toMatch(/^\/dashboard\/templates\/[\w-]{22}$/);
    expect(hrefs.slice(2)).toEqual(['/dashboard/requests', '/dashboard#review']);
    await page.getByTestId('guide-go').nth(1).click();
    await expect(page.getByRole('heading', { level: 1 })).toHaveText('Vendor Onboarding');
    await page.goto('/dashboard/guide');
    await page.getByTestId('guide-go').nth(3).click();
    await expect(page).toHaveURL(/\/dashboard#review$/);

    // The contact button at the end of the FAQ opens the same modal.
    await page.goto('/dashboard/guide');
    await page.getByTestId('guide-faq').getByTestId('contact-open').click();
    await expect(page.getByTestId('guide-faq').getByTestId('contact-email')).toHaveText('support@aiautodeck.com');

    // The guide is for signed-in teams only.
    await page.context().clearCookies({ name: 'dc_session' });
    await page.goto('/dashboard/guide');
    await expect(page).toHaveURL(/\/login/);
  });

  test.describe('on a phone', () => {
    test.use({ viewport: { width: 375, height: 740 } });

    test('guide, help panel and contact modal fit 375px in all four languages', async ({ page }) => {
      await enter(page);
      await page.goto('/dashboard/guide');
      const inViewport = async (locator: Locator) => {
        const box = (await locator.boundingBox())!;
        expect(box.x).toBeGreaterThanOrEqual(0);
        expect(box.x + box.width).toBeLessThanOrEqual(375);
      };
      for (const lang of LANGS) {
        await switchLang(page, lang);
        await expectFitsViewport(page);
        await page.getByTestId('guide-faq-item').nth(4).locator('summary').click();
        await expectFitsViewport(page);
        await page.getByTestId('guide-faq-item').nth(4).locator('summary').click();

        await page.getByTestId('help-button').click();
        await inViewport(page.getByTestId('help-panel'));
        await expectFitsViewport(page);
        await page.keyboard.press('Escape');

        await page.getByTestId('side-support').getByTestId('contact-open').click();
        await inViewport(page.getByTestId('side-support').getByTestId('contact-modal'));
        await page.keyboard.press('Escape');
        // On a phone the legal links stay in the page footer, not in the stacked sidebar.
        await expect(page.getByTestId('side-legal')).toBeHidden();
        await expect(page.locator('.main-legal a')).toHaveCount(3);
      }
    });
  });
});
