import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { Db } from '@/lib/db';
import { MAX_EMAIL_ATTEMPTS, queueEmail, retryPendingEmails } from '@/lib/email/send';
import { testDb } from '../helpers';

const RESEND = { EMAIL_DRIVER: 'resend', RESEND_API_KEY: 're_test', EMAIL_FROM: 'DocCollect <no-reply@example.com>', NODE_ENV: 'test' };
const MSG = {
  workspaceId: null,
  to: 'owner@example.com',
  template: 'expiry_digest' as const,
  locale: 'en' as const,
  vars: { workspaceName: 'Haein', lines: ['Acme — License: expires in 5 day(s)'], link: 'https://x/dashboard/expiry' },
};
const MIN = 60_000;

const ok = () => vi.fn(async () => Response.json({ id: 'email_1' }));
const down = () => vi.fn(async () => new Response('unavailable', { status: 503 }));
const asFetch = (f: unknown) => f as typeof fetch;

let db: Db;
beforeEach(() => {
  db = testDb();
  vi.spyOn(console, 'error').mockImplementation(() => {});
});

const row = (id: number) => db.prepare('SELECT status, attempts, error FROM email_outbox WHERE id = ?').get(id) as { status: string; attempts: number; error: string | null };
const settled = () => new Promise((resolve) => setTimeout(resolve, 0));

describe('email outbox', () => {
  it('only records the message with the log driver', async () => {
    const fetchMock = ok();
    const id = queueEmail(db, MSG, { EMAIL_DRIVER: 'log', NODE_ENV: 'test' }, asFetch(fetchMock));
    expect(row(id)).toMatchObject({ status: 'logged', attempts: 0 });
    expect(fetchMock).not.toHaveBeenCalled();
    expect(await retryPendingEmails(db, { EMAIL_DRIVER: 'log' }, asFetch(fetchMock))).toEqual({ sent: 0, failed: 0 });
  });

  it('falls back to the log driver when resend is selected but not fully configured', () => {
    const id = queueEmail(db, MSG, { EMAIL_DRIVER: 'resend', NODE_ENV: 'test' }, asFetch(ok()));
    expect(row(id).status).toBe('logged');
  });

  it('delivers through Resend and marks the row sent', async () => {
    const fetchMock = ok();
    const id = queueEmail(db, MSG, RESEND, asFetch(fetchMock));
    await settled();
    expect(row(id)).toMatchObject({ status: 'sent', attempts: 1, error: null });
    const [url, init] = fetchMock.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe('https://api.resend.com/emails');
    expect((init.headers as Record<string, string>).Authorization).toBe('Bearer re_test');
    expect(JSON.parse(init.body as string)).toMatchObject({ from: RESEND.EMAIL_FROM, to: ['owner@example.com'] });
  });

  it('keeps a failed delivery in the outbox and retries it later', async () => {
    const id = queueEmail(db, MSG, RESEND, asFetch(down()));
    await settled();
    expect(row(id)).toMatchObject({ status: 'failed', attempts: 1 });
    expect(row(id).error).toContain('503');

    expect(await retryPendingEmails(db, RESEND, asFetch(ok()))).toEqual({ sent: 1, failed: 0 });
    expect(row(id)).toMatchObject({ status: 'sent', attempts: 2, error: null });
    // Nothing left to do on the next run.
    const again = ok();
    expect(await retryPendingEmails(db, RESEND, asFetch(again))).toEqual({ sent: 0, failed: 0 });
    expect(again).not.toHaveBeenCalled();
  });

  it('picks up rows stranded in "queued" by a restart, but not ones still in flight', async () => {
    const now = Date.now();
    db.prepare(`INSERT INTO email_outbox (to_email, template, locale, subject, body, status, created_at) VALUES ('a@example.com', 'expiry_digest', 'en', 's', 'b', 'queued', ?)`).run(now - 10 * MIN);
    db.prepare(`INSERT INTO email_outbox (to_email, template, locale, subject, body, status, created_at) VALUES ('b@example.com', 'expiry_digest', 'en', 's', 'b', 'queued', ?)`).run(now - 1000);
    const fetchMock = ok();
    expect(await retryPendingEmails(db, RESEND, asFetch(fetchMock), now)).toEqual({ sent: 1, failed: 0 });
    expect(JSON.parse((fetchMock.mock.calls[0] as unknown as [string, RequestInit])[1].body as string).to).toEqual(['a@example.com']);
  });

  it('gives up after the maximum number of attempts and on week-old messages', async () => {
    const id = queueEmail(db, MSG, RESEND, asFetch(down()));
    await settled();
    for (let i = 1; i < MAX_EMAIL_ATTEMPTS; i++) expect(await retryPendingEmails(db, RESEND, asFetch(down()))).toEqual({ sent: 0, failed: 1 });
    expect(row(id).attempts).toBe(MAX_EMAIL_ATTEMPTS);
    const fetchMock = ok();
    expect(await retryPendingEmails(db, RESEND, asFetch(fetchMock))).toEqual({ sent: 0, failed: 0 });

    db.prepare(`INSERT INTO email_outbox (to_email, template, locale, subject, body, status, created_at) VALUES ('old@example.com', 'expiry_digest', 'en', 's', 'b', 'failed', ?)`).run(Date.now() - 8 * 24 * 60 * MIN);
    expect(await retryPendingEmails(db, RESEND, asFetch(fetchMock))).toEqual({ sent: 0, failed: 0 });
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('sends each message once when two retry runs overlap', async () => {
    const ids = [queueEmail(db, MSG, RESEND, asFetch(down())), queueEmail(db, { ...MSG, to: 'second@example.com' }, RESEND, asFetch(down()))];
    await settled();
    const fetchMock = ok();
    const runs = await Promise.all([retryPendingEmails(db, RESEND, asFetch(fetchMock)), retryPendingEmails(db, RESEND, asFetch(fetchMock))]);
    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(runs[0].sent + runs[1].sent).toBe(2);
    for (const id of ids) expect(row(id)).toMatchObject({ status: 'sent', attempts: 2 });
  });

  it('does not let a delivery that outlived its lease overwrite a later result', async () => {
    let release!: (r: Response) => void;
    const slow = vi.fn(() => new Promise<Response>((resolve) => (release = resolve)));
    const id = queueEmail(db, MSG, RESEND, asFetch(slow));
    // Still in flight: the retry job must not touch it yet.
    expect(await retryPendingEmails(db, RESEND, asFetch(ok()))).toEqual({ sent: 0, failed: 0 });
    // Lease expired: the retry job takes over and succeeds.
    expect(await retryPendingEmails(db, RESEND, asFetch(ok()), Date.now() + 5 * MIN)).toEqual({ sent: 1, failed: 0 });
    release(new Response('late failure', { status: 503 }));
    await settled();
    expect(row(id)).toMatchObject({ status: 'sent', attempts: 2, error: null });
  });

  it('survives a network exception without throwing into the caller', async () => {
    const id = queueEmail(db, MSG, RESEND, asFetch(vi.fn(async () => Promise.reject(new Error('ECONNRESET')))));
    await settled();
    expect(row(id)).toMatchObject({ status: 'failed', attempts: 1 });
    expect(row(id).error).toContain('ECONNRESET');
  });
});
