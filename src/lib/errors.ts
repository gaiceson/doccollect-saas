export const ERROR_CODES = [
  'invalid_input',
  'email_invalid',
  'password_too_short',
  'email_taken',
  'signup_disabled',
  'invalid_credentials',
  'rate_limited',
  'name_required',
  'not_found',
  'limit_requests',
  'limit_recipients',
  'plan_required',
  'recipient_has_requests',
  'template_empty',
  'link_invalid',
  'item_locked',
  'file_missing',
  'file_too_large',
  'file_type_invalid',
  'expiry_required',
  'expiry_invalid',
  'expiry_past',
  'reason_required',
  'invalid_state',
  'stale_review',
  'billing_not_configured',
  'billing_failed',
  'color_invalid',
  'logo_invalid',
  'oauth_failed',
  'oauth_state',
  'oauth_email',
  'unknown',
] as const;

export type ErrorCode = (typeof ERROR_CODES)[number];

/** A user-facing, translatable failure. `code` is a key of `dict.errors`. */
export class AppError extends Error {
  constructor(public readonly code: ErrorCode) {
    super(code);
    this.name = 'AppError';
  }
}

export function isErrorCode(v: unknown): v is ErrorCode {
  return typeof v === 'string' && (ERROR_CODES as readonly string[]).includes(v);
}

export type Result<T> = { ok: true; value: T } | { ok: false; code: ErrorCode };

/** Runs `fn`, converting AppError into a Result. Anything else is a bug and propagates. */
export async function attempt<T>(fn: () => T | Promise<T>): Promise<Result<T>> {
  try {
    return { ok: true, value: await fn() };
  } catch (e) {
    if (e instanceof AppError) return { ok: false, code: e.code };
    throw e;
  }
}
