# Languages

## What exists

| Language | Code | Catalog           | Status                                                     |
| -------- | ---- | ----------------- | ---------------------------------------------------------- |
| English  | `en` | `src/i18n/en.ts`  | The source of truth; defines every message and its shape.  |
| Hindi    | `hi` | `src/i18n/hi.ts`  | Complete. **Not yet reviewed by a native-speaker editor.** |

The Hindi text was written for this change and favors the short, familiar words used in Hindi software
(खोलें, बंद करें, ज़ूम, पृष्ठ). Before v1.0 it should be read by someone who reads Hindi daily; wording
changes are one-line edits in `hi.ts`.

## How the catalog works

- `en.ts` is an object of messages. A message with a value in it is a function, so each language decides
  the word order: `recentPage: (page, count) => ...` is "Page 3 of 12" in English and "पृष्ठ 3 / 12" in Hindi.
- `Catalog` (exported from `en.ts`) is derived from the English object. Another language is typed as
  `Catalog`, so a missing message, an extra one, or one with different parameters is a compile error.
- `I18nProvider` holds the current language. Components call `useI18n()` and read `t.<message>`. With no
  provider the interface is English, which is what component tests rely on.
- The starting language is the saved choice (`localStorage`, key `azaadee.locale`), else the first system
  language the app has (`hi-IN` is Hindi), else English. If the device refuses to store the choice, the
  language still changes for the session.
- The provider sets `<html lang>`, so screen readers and the web view's font selection follow the language.
- Errors are kept as the failure itself, not as text, and worded when shown, so a message on screen changes
  language together with the rest.

Not translated on purpose: the product name, "PDF", "MB", and file names and document titles, which are
the document's own.

## Adding a language

1. Copy `src/i18n/hi.ts` to `src/i18n/<code>.ts` and translate it. Keep the exported type `Catalog`.
2. Add it to `LOCALES` in `src/i18n/locales.ts`, with its name written in that language.
3. If it uses a script the bundled font does not cover, bundle a Noto font for it as described below.
4. Run `npm run check`. The catalog tests verify that every message exists with the same parameters.

## Fonts

Noto Sans Devanagari (SIL OFL 1.1, see `THIRD_PARTY_NOTICES.md`) is bundled in weights 400 and 700 as
WOFF2, about 100 KB together. The `@font-face` rules in `src/styles.css` limit it to the Devanagari range,
so the browser loads a file only once a Devanagari character is on screen. Latin text stays in the system
font. Vite is told never to inline assets (`assetsInlineLimit: 0`): the app's content security policy only
allows files from the app itself, not `data:` URLs.

Text inside a document is drawn with the document's own fonts. A file that names a font it does not embed
is shown with PDF.js's substitutes, which do not cover Indic scripts; that is a property of the file, not
of this setting.

## Search normalization

`fold` in `src/search/find.ts` is applied to both the query and each page's text, and keeps a map back to
the original characters so highlights stay exact.

| Rule                                                    | Example                                  |
| ------------------------------------------------------- | ---------------------------------------- |
| Case-insensitive, white space collapsed, soft hyphen    | `Co-op` finds `co\u00adop`                |
| Indic text decomposed (canonical equivalents are equal) | precomposed क़ = क + nukta; Bengali ো     |
| Nuktas ignored                                          | आज़ादी and आजादी find each other         |
| Candrabindu read as anusvara                            | माँ and मां find each other               |
| Zero-width joiner and non-joiner ignored                | क्‍ष with or without a joiner             |
| Indic and Arabic-Indic digits read as 0-9               | 2026 finds २०२६                          |

Deliberately **not** folded:

- Anusvara versus a conjunct nasal (हिंदी and हिन्दी). These are different spellings of a word and readers
  search for the one they see.
- Vowel signs, so कि and की stay different.
- Matches may start or end inside a letter's marks (क finds the क in कि). This is plain substring search, as
  for Latin text; whole-word matching is not offered.
- Transliteration ("hindi" finding हिंदी) and stemming are out of scope.

Text extracted from a PDF with a broken text mapping (common in older Hindi documents that use legacy
non-Unicode fonts) is not Unicode Hindi at all and cannot be searched; no normalization can repair it.
