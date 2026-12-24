import { en } from "./en";
import { hi } from "./hi";

/** A language the interface can be shown in. Add one here, with a catalog file, to support another. */
export const LOCALES = {
  en: { name: "English", messages: en },
  hi: { name: "हिन्दी", messages: hi },
} as const;

export type Locale = keyof typeof LOCALES;

export const DEFAULT_LOCALE: Locale = "en";

export function isLocale(value: unknown): value is Locale {
  return typeof value === "string" && Object.hasOwn(LOCALES, value);
}

/**
 * Picks the language to start in: the reader's saved choice if it is still supported, otherwise the first
 * of the system's preferred languages we have ("hi-IN" is Hindi), otherwise English.
 */
export function chooseLocale(saved: string | null, preferred: readonly string[]): Locale {
  if (isLocale(saved)) {
    return saved;
  }
  for (const tag of preferred) {
    const primary = tag.split(/[-_]/u, 1)[0]?.toLowerCase();
    if (isLocale(primary)) {
      return primary;
    }
  }
  return DEFAULT_LOCALE;
}
