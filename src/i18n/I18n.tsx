import { createContext, useCallback, useContext, useEffect, useMemo, useState } from "react";
import type { ReactNode } from "react";
import type { Catalog } from "./en";
import { chooseLocale, DEFAULT_LOCALE, LOCALES, type Locale } from "./locales";

const STORAGE_KEY = "azaadee.locale";

export interface I18n {
  locale: Locale;
  setLocale: (locale: Locale) => void;
  /** The messages in the current language. */
  t: Catalog;
}

// Without a provider (a test rendering one component, say) the interface is simply English.
const I18nContext = createContext<I18n>({
  locale: DEFAULT_LOCALE,
  setLocale: () => {
    // Nothing to change: there is no provider holding the language.
  },
  t: LOCALES[DEFAULT_LOCALE].messages,
});

function readSaved(): string | null {
  try {
    return window.localStorage.getItem(STORAGE_KEY);
  } catch {
    // Storage can be unavailable (some webviews, private modes). The choice then lasts for the session.
    return null;
  }
}

function save(locale: Locale) {
  try {
    window.localStorage.setItem(STORAGE_KEY, locale);
  } catch {
    // See `readSaved`.
  }
}

/** Holds the interface language, remembers it on this device and tells the page which language it is in. */
export function I18nProvider({ children, initial }: { children: ReactNode; initial?: Locale }) {
  const [locale, setLocaleState] = useState<Locale>(
    () => initial ?? chooseLocale(readSaved(), navigator.languages),
  );

  // Screen readers and the browser's font selection both go by the document's language.
  useEffect(() => {
    document.documentElement.lang = locale;
  }, [locale]);

  const setLocale = useCallback((next: Locale) => {
    setLocaleState(next);
    save(next);
  }, []);

  const value = useMemo(
    () => ({ locale, setLocale, t: LOCALES[locale].messages }),
    [locale, setLocale],
  );
  return <I18nContext value={value}>{children}</I18nContext>;
}

export function useI18n(): I18n {
  return useContext(I18nContext);
}
