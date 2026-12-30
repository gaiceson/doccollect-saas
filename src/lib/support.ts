/** Where "Contact support" points. Safe to import from client components. */
export const SUPPORT_EMAIL = 'support@aiautodeck.com';

export const HELP_TOPICS = ['overview', 'requests', 'request', 'recipients', 'templates', 'expiry', 'audit', 'billing', 'settings', 'guide'] as const;
export type HelpTopic = (typeof HELP_TOPICS)[number];

/** Which set of quick tips fits a dashboard URL. Unknown pages fall back to the overview tips. */
export function helpTopic(pathname: string): HelpTopic {
  const [section, sub] = pathname.replace(/^\/dashboard\/?/, '').split('/');
  if (section === 'requests') return sub ? 'request' : 'requests';
  return (HELP_TOPICS as readonly string[]).includes(section ?? '') && section !== 'overview' && section !== 'request' ? (section as HelpTopic) : 'overview';
}
