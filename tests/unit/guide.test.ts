import { describe, expect, it } from 'vitest';
import { getDict, LOCALES } from '@/lib/i18n';
import { PLAN_LIMITS, PLAN_PRICES_USD } from '@/lib/plans';
import { LIMITS } from '@/lib/rate-limit';
import { HELP_TOPICS, helpTopic, SUPPORT_EMAIL } from '@/lib/support';

describe('quick help topics', () => {
  it('maps every dashboard URL to its own tips', () => {
    const cases: [string, string][] = [
      ['/dashboard', 'overview'],
      ['/dashboard/', 'overview'],
      ['/dashboard/requests', 'requests'],
      ['/dashboard/requests/AbCdEfGhIjKlMnOpQrStUv', 'request'],
      ['/dashboard/recipients', 'recipients'],
      ['/dashboard/templates', 'templates'],
      ['/dashboard/templates/AbCdEfGhIjKlMnOpQrStUv', 'templates'],
      ['/dashboard/expiry', 'expiry'],
      ['/dashboard/audit', 'audit'],
      ['/dashboard/billing', 'billing'],
      ['/dashboard/settings', 'settings'],
      ['/dashboard/guide', 'guide'],
    ];
    for (const [path, topic] of cases) expect(helpTopic(path), path).toBe(topic);
  });

  it('falls back to the overview tips on unknown pages', () => {
    for (const path of ['/dashboard/unknown', '/dashboard/request', '/dashboard/overview', '/', '']) expect(helpTopic(path), path).toBe('overview');
  });

  it('has exactly three tips per topic in every language', () => {
    for (const l of LOCALES) {
      const { tips } = getDict(l).help;
      expect(Object.keys(tips).sort(), l).toEqual([...HELP_TOPICS].sort());
      for (const topic of HELP_TOPICS) {
        expect(tips[topic], `${l}.${topic}`).toHaveLength(3);
        expect(new Set(tips[topic]).size, `${l}.${topic} repeats a tip`).toBe(3);
      }
    }
  });
});

describe('user guide content', () => {
  it('has three terms, four steps and five questions in every language', () => {
    for (const l of LOCALES) {
      const g = getDict(l).guide;
      expect(g.terms, l).toHaveLength(3);
      expect(g.steps, l).toHaveLength(4);
      expect(g.faq, l).toHaveLength(5);
      for (const x of g.terms) expect(x.term.length * x.body.length, l).toBeGreaterThan(0);
      for (const x of g.steps) expect(x.title.length * x.body.length, l).toBeGreaterThan(0);
      for (const x of g.faq) expect(x.q.length * x.a.length, l).toBeGreaterThan(0);
    }
  });

  it('quotes button labels exactly as the app shows them', () => {
    for (const l of LOCALES) {
      const d = getDict(l);
      const [, security, remind, download] = d.guide.faq.map((f) => f.a);
      expect(remind, l).toContain(d.requests.resend);
      expect(remind, l).toContain(String(LIMITS.inviteResend[0]));
      expect(security, l).toContain(d.nav.audit);
      expect(download, l).toBeTruthy();
      expect(d.guide.terms[0]!.body, l).toContain(d.requests.magicLink);
      expect(d.guide.previewHint, l).toContain(d.requests.preview);
      expect(d.help.tips.request[0], l).toContain(d.requests.preview);
      expect(d.help.tips.request[2], l).toContain(d.requests.regenerate);
      expect(d.help.tips.recipients[1], l).toContain(d.recipients.locale);
      expect(d.help.tips.billing[2], l).toContain(d.billing.manage);
      expect(d.help.tips.overview[1], l).toContain(d.dash.reviewQueue);
      expect(d.help.tips.overview[2], l).toContain(d.dash.newRequest);
      expect(d.help.tips.guide[1], l).toContain(d.guide.go);
      expect(d.help.tips.guide[2], l).toContain(d.nav.contact);
    }
  });

  it('states plan limits and prices that match the code', () => {
    const MB = 1024 * 1024;
    for (const l of LOCALES) {
      const plans = getDict(l).guide.faq[4]!.a;
      for (const n of [PLAN_LIMITS.free.activeRequests, PLAN_LIMITS.pro.activeRequests, PLAN_LIMITS.free.maxFileBytes / MB, PLAN_LIMITS.pro.maxFileBytes / MB]) expect(plans, l).toContain(String(n));
      expect(plans, l).toContain(`$${PLAN_PRICES_USD.pro}`);
      expect(plans, l).toContain(`$${PLAN_PRICES_USD.business}`);
      for (const name of ['Free', 'Pro', 'Business']) expect(plans, l).toContain(name);
    }
  });

  it('sends support requests to the support mailbox', () => {
    expect(SUPPORT_EMAIL).toBe('support@aiautodeck.com');
  });
});
