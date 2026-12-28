'use client';

import { createContext, useCallback, useContext, useEffect, useMemo, useOptimistic, useTransition, type ReactNode } from 'react';
import { useRouter } from 'next/navigation';
import type { Dict } from '@/lib/i18n';
import { isLocale, LOCALE_COOKIE } from '@/lib/i18n/config';
import type { Locale } from '@/lib/types';

interface I18n {
  locale: Locale;
  /** Dictionary of the language the page was rendered in. */
  d: Dict;
  /** Switches language: saved to the `lang` cookie and localStorage, then the page re-renders in place. */
  setLocale: (locale: Locale) => void;
  pending: boolean;
}

const I18nContext = createContext<I18n | null>(null);

function readCookie(): string | null {
  const match = document.cookie.match(new RegExp(`(?:^|;\\s*)${LOCALE_COOKIE}=([^;]*)`));
  return match ? (match[1] ?? null) : null;
}

function readStored(): string | null {
  try {
    return window.localStorage.getItem(LOCALE_COOKIE);
  } catch {
    return null; // storage blocked (private mode, embedded webview): the cookie alone still works
  }
}

function store(locale: Locale): void {
  try {
    window.localStorage.setItem(LOCALE_COOKIE, locale);
  } catch {
    /* see readStored */
  }
}

function persist(locale: Locale): void {
  const secure = window.location.protocol === 'https:' ? '; Secure' : '';
  document.cookie = `${LOCALE_COOKIE}=${locale}; Path=/; Max-Age=31536000; SameSite=Lax${secure}`;
  store(locale);
}

/**
 * Client side of i18n. The server renders every page from the `lang` cookie and hands the
 * matching dictionary to this provider; URLs never carry a language. Switching writes the
 * cookie + localStorage and refreshes the server-rendered tree without a navigation.
 */
export function I18nProvider({ locale, dict, children }: { locale: Locale; dict: Dict; children: ReactNode }) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const [shown, setShown] = useOptimistic(locale);

  const setLocale = useCallback(
    (next: Locale) => {
      persist(next);
      startTransition(() => {
        setShown(next);
        router.refresh();
      });
    },
    [router, setShown],
  );

  // The cookie is what the server reads. localStorage mirrors it and restores the choice
  // when the cookie is missing (expired or cleared). Nothing is written before a choice exists.
  useEffect(() => {
    const cookie = readCookie();
    const stored = readStored();
    if (cookie === null) {
      if (!isLocale(stored)) return;
      if (stored !== locale) setLocale(stored);
      else persist(stored);
    } else if (isLocale(cookie) && stored !== cookie) {
      store(cookie);
    }
  }, [locale, setLocale]);

  const value = useMemo(() => ({ locale: shown, d: dict, setLocale, pending }), [shown, dict, setLocale, pending]);
  return <I18nContext value={value}>{children}</I18nContext>;
}

export function useI18n(): I18n {
  const ctx = useContext(I18nContext);
  if (!ctx) throw new Error('useI18n must be used inside <I18nProvider>');
  return ctx;
}
