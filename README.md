# DocCollect

Document collection & expiry-tracking portal for B2B teams (accounting, HR, logistics, legal, real estate, agencies).

Send a vendor, new hire or tenant **one private link**. They upload the documents you asked for without creating an account. You approve or reject in one click, and DocCollect tracks every expiry date.

- **Stack:** Next.js 16 (App Router, Server Actions) · React 19 · TypeScript · SQLite (`better-sqlite3`) · local-disk uploads
- **Deploy target:** Hostinger VPS (Ubuntu, Node 22) behind Cloudflare Tunnel — `https://doccollect.aiautodeck.com`
- **Billing:** Creem (`BILLING_PROVIDER=creem`) — Pro $49/mo, Business $99/mo
- **Languages:** English (default), 한국어, 日本語, Español — switched with the header language menu (UI, errors, emails). No `/ko/`-style URL prefixes: the choice lives in the `lang` cookie + `localStorage`, dictionaries are `src/locales/{en,ko,ja,es}.json`, and client components read them through a React Context (`useI18n`). Legal pages keep the English original (plus the existing Korean rendition)

## Features

| Area | What it does |
| --- | --- |
| Auth & workspaces | Email + password (scrypt). Session cookie whose SHA-256 hash is stored in the DB. Every query is scoped by `workspace_id`. `ALLOW_SIGNUP` switch, `npm run db:seed`. |
| Templates & recipients | 3 starter templates (Vendor Onboarding, Employee KYC, Tenant Screening) plus custom templates with per-document *required* / *needs expiry date* flags. |
| Recipient portal `/r/[token]` | Login-free upload of PDF/JPG/PNG (magic-byte verified, ≤ 25 MB), expiry date entry, rejection reason and re-upload. |
| Statuses | `Pending → Uploaded → Approved / Rejected → Expiring Soon (≤ 30 days) / Expired` |
| Dashboard | Progress, one-click approve / reject queue, expiry tracker (30 / 7 days / expired) with CSV export, audit log. |
| Plans | Free (3 active requests, 3 recipients, 10 MB) · Pro (50, expiry tracking, CSV) · Business (unlimited, audit export, white-label logo & colour). |
| Billing | Creem checkout with `metadata[workspace_id]` / `metadata[plan_tier]`, `creem-signature` HMAC-SHA256 webhook, idempotent `billing_events`, `BILLING_PORTAL_URL`. |
| Legal | `/terms`, `/privacy`, `/refund` — public, linked from the footer and the billing page. |
| Security & ops | DB-backed rate limits keyed on `CF-Connecting-IP` (fallback `X-Forwarded-For`), `APP_URL` origin normalisation, `validateEnv()` startup warnings, security headers. |

## Local development

```bash
cp .env.example .env        # then edit; for local use set APP_URL=http://localhost:3000
npm install
npm run dev                 # http://localhost:3000
```

The SQLite database and schema are created automatically on first use.

```bash
npm run typecheck           # next typegen && tsc --noEmit
npm run lint                # eslint
npm test                    # vitest: unit + integration
npm run build
npx playwright install chromium   # first time only
npx playwright test         # E2E against the production build (isolated DB in .data/e2e)
```

## Production (Hostinger VPS + Cloudflare Tunnel)

```bash
git clone https://github.com/gaiceson/doccollect-saas.git && cd doccollect-saas
cp .env.example .env && nano .env      # set APP_URL, APP_SECRET, CREEM_* …
npm ci
npm run build                          # APP_URL must be set at build time too
SEED_EMAIL=you@company.com SEED_PASSWORD='long-password' npm run db:seed
npm run start                          # listens on PORT (default 3000)
```

Run it under a process manager, e.g. `pm2 start npm --name doccollect -- run start`, and point the Cloudflare Tunnel at `http://localhost:3000`.

- **Data lives in `.data/`** (`doccollect.db` + `uploads/`). Back this directory up.
- **Expiry reminder emails & email retries** — add a daily cron job (it also re-sends emails that failed or were interrupted, up to 5 attempts):
  `0 0 * * * curl -fsS -X POST -H "Authorization: Bearer $CRON_SECRET" http://127.0.0.1:3000/api/cron/expiry`
- **Health check:** `GET /api/health`
- On start, `validateEnv()` logs a `[doccollect:env]` warning for every missing or unsafe setting.

### Creem setup

1. Create two subscription products (Pro $49/mo, Business $99/mo) and put their ids in `CREEM_PRODUCT_PRO` and `CREEM_PRODUCT_AGENCY`.
2. Set `CREEM_API_KEY`. Keys starting with `creem_test_` automatically use Creem's test API.
3. Add a webhook to `https://doccollect.aiautodeck.com/api/webhooks/billing` and copy its signing secret into `CREEM_WEBHOOK_SECRET`.
4. Set `BILLING_PORTAL_URL` to your Creem customer-portal link.

| Webhook event | Effect |
| --- | --- |
| `checkout.completed`, `subscription.active`, `subscription.paid`, `subscription.trialing`, `subscription.update` (active) | Plan set from the **product id** (`CREEM_PRODUCT_PRO` → Pro, `CREEM_PRODUCT_AGENCY` → Business) |
| `subscription.scheduled_cancel` | Status "cancels at period end"; access unchanged |
| `subscription.canceled` | Access kept until the paid period ends, then Free |
| `subscription.expired`, `subscription.paused` | Downgrade to Free |

Events are deduplicated by event id, ignored when older than the last applied event, and always logged in `billing_events`. While a subscription is live, only `checkout.completed` can move the workspace to a *different* subscription id, so a late renewal of a superseded subscription can never overwrite the current plan.

**Pro → Business** does not open a second checkout: the existing subscription is upgraded in place via `POST /v1/subscriptions/{id}/upgrade` (prorated, charged immediately), so customers are never billed for two subscriptions. Downgrades and cancellations go through the customer portal.

### Social sign-in (optional)

`/login` and `/signup` show "Continue with Google / Microsoft / GitHub / Kakao" above the email form. A button appears only when **both** `<PROVIDER>_CLIENT_ID` and `<PROVIDER>_CLIENT_SECRET` are set, so a server without credentials simply has no social buttons. Kakao is listed first for Korean visitors.

Register this redirect URI at each provider: `{APP_URL}/api/auth/oauth/{google|microsoft|github|kakao}/callback`.

| Provider | Where | Notes |
| --- | --- | --- |
| Google | Google Cloud Console → OAuth client (Web) | scopes `openid email profile` |
| Microsoft | Entra ID → App registration | Add the optional **ID token** claims `email` and `xms_edov` (Token configuration, or `optionalClaims.idToken` in the app manifest). `MICROSOFT_TENANT_ID` defaults to `common` |
| GitHub | Developer settings → OAuth App | uses the primary, verified email |
| Kakao | Kakao Developers → Kakao Login | client id = REST API key; enable **Client Secret**; turn on consent items `account_email`, `profile_nickname` |

How accounts are matched (`src/lib/services/oauth.ts`):

- A returning social user is recognised by the provider's account id, never by email.
- An email is used only when the provider vouches for it (Google `email_verified`, GitHub primary + verified, Kakao valid + verified, Microsoft `xms_edov` or a personal account — an Entra tenant admin can put any address into `email`, so work accounts without `xms_edov` are refused).
- First social sign-in with a new email creates the user, a workspace and the starter templates (respects `ALLOW_SIGNUP`).
- If an account with that email already exists it is linked. Because password sign-ups are not email-verified, the first link **turns off the old password and signs out existing sessions**, so someone who registered the address before its owner cannot stay in the account. The owner is told on the next page and signs in with the social button from then on.
- The flow is protected by a random `state` in an HttpOnly, SameSite=Lax cookie scoped to `/api/auth/oauth`.

A paid plan picked on the landing page (`/signup?plan=pro`) is carried through email or social sign-in to `/dashboard/billing?plan=pro`.

## Environment variables

See [`.env.example`](.env.example) for the full annotated list.

## Project layout

```
src/app            pages, server actions (actions.ts) and API routes
src/components     shared server/client components
src/lib            domain logic (no Next.js imports, fully unit-tested)
  services/        auth, templates, recipients, requests, uploads, review, expiry, branding
  billing/         Creem checkout + webhook processing
  i18n/            locale config, dictionary loader and legal texts
  db/              SQLite connection + migrations
src/locales/       en / ko / ja / es dictionaries (identical key sets, enforced by tests)
tests/             vitest unit & integration tests
e2e/               Playwright end-to-end tests
scripts/           db:migrate, db:seed, E2E server launcher
```

## Security notes

- Magic links are `requestId.HMAC(APP_SECRET, requestId, tokenVersion)`. No token is stored; "Regenerate link" bumps the version and revokes old links.
- Approve / reject is bound to the file the reviewer had on screen: if the recipient replaces it meanwhile, the decision is refused (`stale_review`). Archived requests are frozen.
- Uploads are identified by magic bytes only; stored under random keys outside the web root and served as attachments with `nosniff`.
- Session-authenticated mutations are Server Actions (built-in Origin check); the session cookie is `HttpOnly`, `SameSite=Lax`, and `Secure` when `APP_URL` is https.
- The legal texts in `src/lib/i18n/legal.ts` are a starting point — have them reviewed before launch.

---

Operated by 해인링크 (HAEIN LINK).
