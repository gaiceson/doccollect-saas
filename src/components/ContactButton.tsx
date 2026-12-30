'use client';

import { useId, useRef, useState, type ReactNode } from 'react';
import { SUPPORT_EMAIL } from '@/lib/support';
import { useI18n } from './I18nProvider';

/** "Contact support" button that opens a modal with the support address. */
export function ContactButton({ className, children }: { className?: string; children?: ReactNode }) {
  const { d } = useI18n();
  const t = d.contact;
  const dialog = useRef<HTMLDialogElement>(null);
  const titleId = useId();
  const [copied, setCopied] = useState(false);

  async function copy() {
    try {
      await navigator.clipboard.writeText(SUPPORT_EMAIL);
      setCopied(true);
    } catch {
      setCopied(false); // clipboard blocked: the address is still on screen to select
    }
  }

  return (
    <>
      <button
        type="button"
        className={className}
        data-testid="contact-open"
        onClick={() => {
          setCopied(false);
          dialog.current?.showModal();
        }}
      >
        {children ?? d.nav.contact}
      </button>
      <dialog
        ref={dialog}
        className="modal"
        aria-labelledby={titleId}
        data-testid="contact-modal"
        onClick={(e) => {
          if (e.target === dialog.current) dialog.current.close(); // click on the backdrop
        }}
      >
        <h2 id={titleId}>{t.title}</h2>
        <p>{t.body}</p>
        <p className="modal-email">
          <span className="small muted">{t.emailLabel}</span>
          <a href={`mailto:${SUPPORT_EMAIL}`} data-testid="contact-email">
            {SUPPORT_EMAIL}
          </a>
        </p>
        <div className="row">
          <a href={`mailto:${SUPPORT_EMAIL}`} className="btn btn-sm">
            {t.mail}
          </a>
          <button type="button" className="btn btn-ghost btn-sm" onClick={copy} data-testid="contact-copy">
            <span aria-live="polite">{copied ? t.copied : t.copy}</span>
          </button>
          <form method="dialog">
            <button className="btn btn-ghost btn-sm" data-testid="contact-close">
              {t.close}
            </button>
          </form>
        </div>
      </dialog>
    </>
  );
}
