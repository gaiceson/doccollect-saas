import { isErrorCode } from '@/lib/errors';
import type { Dict } from '@/lib/i18n';

export type SearchParams = Record<string, string | string[] | undefined>;

/** Renders the `?ok=` / `?error=` result of the previous form submission in the current language. */
export function Flash({ d, params }: { d: Dict; params: SearchParams }) {
  const ok = typeof params.ok === 'string' ? params.ok : '';
  const error = typeof params.error === 'string' ? params.error : '';
  const okMsg = Object.hasOwn(d.flash, ok) ? d.flash[ok as keyof Dict['flash']] : null;
  const errMsg = isErrorCode(error) ? d.errors[error] : error ? d.errors.unknown : null;
  return (
    <>
      {okMsg && (
        <p className="flash flash-ok" role="status" data-testid="flash-ok">
          {okMsg}
        </p>
      )}
      {errMsg && (
        <p className="flash flash-error" role="alert" data-testid="flash-error">
          {errMsg}
        </p>
      )}
    </>
  );
}
