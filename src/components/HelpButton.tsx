'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { useEffect, useRef, useState } from 'react';
import { helpTopic } from '@/lib/support';
import { useI18n } from './I18nProvider';

/** "? Help" in the dashboard header: three tips for the current page plus a link to the full guide. */
export function HelpButton() {
  const { d } = useI18n();
  const t = d.help;
  const pathname = usePathname() || '/dashboard';
  // Remember where the panel was opened, so navigating to another page closes it.
  const [openAt, setOpenAt] = useState<string | null>(null);
  const open = openAt === pathname;
  const wrap = useRef<HTMLDivElement>(null);
  const topic = helpTopic(pathname);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpenAt(null);
    };
    const onDown = (e: PointerEvent) => {
      if (!wrap.current?.contains(e.target as Node)) setOpenAt(null);
    };
    document.addEventListener('keydown', onKey);
    document.addEventListener('pointerdown', onDown);
    return () => {
      document.removeEventListener('keydown', onKey);
      document.removeEventListener('pointerdown', onDown);
    };
  }, [open]);

  return (
    <div className="help" ref={wrap}>
      <button type="button" className="btn btn-ghost btn-sm help-btn" aria-label={t.button} aria-expanded={open} aria-controls="help-panel" data-testid="help-button" onClick={() => setOpenAt(open ? null : pathname)}>
        <span className="help-mark" aria-hidden="true">
          ?
        </span>
        <span className="help-label">{t.button}</span>
      </button>
      {open && (
        <div id="help-panel" className="help-panel card" role="dialog" aria-label={t.title} data-testid="help-panel" data-topic={topic}>
          <h2>{t.title}</h2>
          <ol>
            {t.tips[topic].map((tip) => (
              <li key={tip} data-testid="help-tip">
                {tip}
              </li>
            ))}
          </ol>
          <Link href="/dashboard/guide" data-testid="help-more" onClick={() => setOpenAt(null)}>
            {t.more} →
          </Link>
        </div>
      )}
    </div>
  );
}
