import { fireEvent, render, screen } from "@testing-library/react";
import { existsSync, readFileSync } from "node:fs";
import { resolve } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { TRANSFER_ERRORS } from "../annotations";
import { App } from "../App";
import { describeError } from "../messages";
import { PdfError } from "../pdf/pdfError";
import type { PdfDocument } from "../pdf/pdfDocument";
import { Reader } from "../Reader";
import { stubViewport } from "../test/viewport";
import { en } from "./en";
import { hi } from "./hi";
import { I18nProvider } from "./I18n";
import { LanguageSwitcher } from "./LanguageSwitcher";
import { chooseLocale, LOCALES } from "./locales";

/** Files are read from the project root, which is where `npm test` runs. */
const inProject = (path: string) => resolve(process.cwd(), path);
const read = (path: string) => readFileSync(inProject(path), "utf8");

const DEVANAGARI = /\p{Script=Devanagari}/u;
/** Messages that are punctuation around a value, so there are no words to write in Hindi. */
const WITHOUT_WORDS = new Set<string>(["ofPageCount", "quoted"]);

describe("chooseLocale", () => {
  it("uses the saved choice first", () => {
    expect(chooseLocale("hi", ["en-US"])).toBe("hi");
    expect(chooseLocale("en", ["hi-IN"])).toBe("en");
  });

  it("falls back to the system's preferred languages, in order, by primary language", () => {
    expect(chooseLocale(null, ["hi-IN", "en-US"])).toBe("hi");
    expect(chooseLocale(null, ["ta-IN", "hi", "en"])).toBe("hi");
    expect(chooseLocale(null, ["HI_in"])).toBe("hi");
  });

  it("ignores a saved language that is no longer supported, and defaults to English", () => {
    expect(chooseLocale("xx", ["en-GB"])).toBe("en");
    expect(chooseLocale("toString", [])).toBe("en");
    expect(chooseLocale(null, ["fr-FR", "ta-IN"])).toBe("en");
    expect(chooseLocale(null, [])).toBe("en");
  });
});

describe("the message catalogs", () => {
  const keys = Object.keys(en) as (keyof typeof en)[];

  it("give every language every message, of the same kind", () => {
    for (const { messages } of Object.values(LOCALES)) {
      expect(Object.keys(messages).sort()).toEqual([...keys].sort());
      for (const key of keys) {
        expect(typeof messages[key], key).toBe(typeof en[key]);
        if (typeof en[key] === "function") {
          expect((messages[key] as (...args: never[]) => string).length, key).toBe(
            (en[key] as (...args: never[]) => string).length,
          );
        }
      }
    }
  });

  it("are written in Devanagari in Hindi, and no message is left empty", () => {
    for (const key of keys) {
      const message = hi[key];
      // A message is text, a function that builds text, or a group of texts.
      const texts =
        typeof message === "function"
          ? [(message as (...args: unknown[]) => string)(...sampleArguments(key))]
          : typeof message === "string"
            ? [message]
            : Object.values(message);
      for (const text of texts) {
        expect(text, key).not.toBe("");
        if (!WITHOUT_WORDS.has(key)) {
          expect(DEVANAGARI.test(text), `${key}: ${text}`).toBe(true);
        }
      }
    }
  });

  it("give every language every message within a group", () => {
    for (const { messages } of Object.values(LOCALES)) {
      expect(Object.keys(messages.transferError).sort()).toEqual([...TRANSFER_ERRORS].sort());
    }
  });

  it("put the values given to them into the text, in every language", () => {
    for (const { messages } of Object.values(LOCALES)) {
      expect(messages.recentPage(3, 12)).toMatch(/3\D+12/u);
      expect(messages.pageLabel(3, 12)).toMatch(/3\D+12/u);
      expect(messages.goToPage(7)).toContain("7");
      expect(messages.ofPageCount(12)).toContain("12");
      expect(messages.removeRecent("report.pdf")).toContain("report.pdf");
      expect(messages.outlineEntry("Chapter", 9)).toContain("Chapter");
      expect(messages.outlineEntry("Chapter", 9)).toContain("9");
      expect(messages.searchingProgress(4, 20)).toMatch(/4\D+20|20\D+4/u);
      expect(messages.matchPosition(2, 9, false)).toMatch(/2\D+9|9\D+2/u);
      expect(messages.matchPosition(2, 9, true)).toContain("9+");
      expect(messages.errorTooLarge("“a.pdf”", 100)).toContain("100");
    }
  });
});

/** Arguments of the right types for a catalog function, found by trying them (names, then numbers). */
function sampleArguments(key: keyof typeof en): unknown[] {
  switch (key) {
    case "removeRecent":
    case "quoted":
      return ["report.pdf"];
    case "outlineEntry":
      return ["Chapter", 3];
    case "matchPosition":
      return [2, 9, false];
    case "stillSearching":
    case "errorPassword":
    case "errorCorrupt":
    case "errorNotPdf":
    case "errorUnreadable":
    case "errorUnknown":
      return ["“a.pdf”"];
    case "errorTooLarge":
      return ["“a.pdf”", 100];
    default:
      return [3, 12];
  }
}

describe("error messages", () => {
  it("are worded in the language given", () => {
    const failure = new PdfError("password", null);

    expect(describeError(en, failure, "a.pdf")).toBe(
      "“a.pdf” is protected with a password. Password-protected PDFs cannot be opened yet.",
    );
    expect(describeError(hi, failure, "a.pdf")).toContain("“a.pdf”");
    expect(DEVANAGARI.test(describeError(hi, failure, "a.pdf"))).toBe(true);
  });

  it("say 'that file' when the name is not known, and how large the limit is", () => {
    const tooLarge = { kind: "tooLarge", limitBytes: 100 * 1024 * 1024 };

    expect(describeError(en, tooLarge)).toBe("That file is too large. The limit is 100 MB.");
    expect(describeError(hi, tooLarge)).toContain("वह फ़ाइल");
    expect(describeError(hi, tooLarge)).toContain("100");
  });
});

describe("the home screen", () => {
  beforeEach(() => {
    window.localStorage.clear();
    vi.spyOn(navigator, "languages", "get").mockReturnValue(["en-US"]);
  });
  afterEach(() => {
    vi.restoreAllMocks();
    window.localStorage.clear();
    document.documentElement.lang = "";
  });

  it("starts in the system's language, and tells the page which it is", () => {
    vi.spyOn(navigator, "languages", "get").mockReturnValue(["hi-IN", "en-IN"]);

    render(
      <I18nProvider>
        <App />
      </I18nProvider>,
    );

    expect(screen.getByText("कोई विज्ञापन नहीं")).toBeInTheDocument();
    expect(document.documentElement.lang).toBe("hi");
  });

  it("switches language at once and remembers the choice for next time", () => {
    const first = render(
      <I18nProvider>
        <App />
      </I18nProvider>,
    );
    expect(screen.getByText("No ads")).toBeInTheDocument();

    fireEvent.change(screen.getByRole("combobox", { name: "Language" }), {
      target: { value: "hi" },
    });

    expect(screen.getByText("कोई विज्ञापन नहीं")).toBeInTheDocument();
    expect(screen.queryByText("No ads")).not.toBeInTheDocument();
    // The control is relabelled too, and names every language in itself.
    expect(screen.getByRole("combobox", { name: "भाषा" })).toBeInTheDocument();
    expect(screen.getByRole("option", { name: "English" })).toBeInTheDocument();
    expect(screen.getByRole("option", { name: "हिन्दी" })).toBeInTheDocument();
    expect(document.documentElement.lang).toBe("hi");

    first.unmount();
    render(
      <I18nProvider>
        <App />
      </I18nProvider>,
    );
    expect(screen.getByText("कोई विज्ञापन नहीं")).toBeInTheDocument();
  });

  it("prefers the saved language to the system's", () => {
    window.localStorage.setItem("azaadee.locale", "en");
    vi.spyOn(navigator, "languages", "get").mockReturnValue(["hi-IN"]);

    render(
      <I18nProvider>
        <App />
      </I18nProvider>,
    );

    expect(screen.getByText("No ads")).toBeInTheDocument();
  });

  it("works when the device will not store the choice", () => {
    vi.spyOn(Storage.prototype, "getItem").mockImplementation(() => {
      throw new Error("denied");
    });
    vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => {
      throw new Error("denied");
    });

    render(
      <I18nProvider>
        <LanguageSwitcher />
        <App />
      </I18nProvider>,
    );
    fireEvent.change(screen.getAllByRole("combobox", { name: "Language" })[0] as HTMLElement, {
      target: { value: "hi" },
    });

    expect(screen.getByText("कोई विज्ञापन नहीं")).toBeInTheDocument();
  });

  it("is English when nothing provides a language", () => {
    render(<App />);

    expect(screen.getByText("No ads")).toBeInTheDocument();
  });
});

describe("the reader", () => {
  let restoreViewport: () => void;
  beforeEach(() => {
    restoreViewport = stubViewport({
      pages: { width: 800, height: 600 },
      thumbnails: { width: 152, height: 400 },
    });
  });
  afterEach(() => {
    restoreViewport();
  });

  const document: PdfDocument = {
    pageCount: 3,
    pageSize: () => Promise.resolve({ width: 200, height: 300 }),
    renderPage: () => ({ done: Promise.resolve(), cancel: vi.fn() }),
    pageText: () => Promise.resolve({ runs: [] }),
    renderTextLayer: () => ({ done: Promise.resolve(), cancel: vi.fn() }),
    outline: () => Promise.resolve([]),
    close: () => Promise.resolve(),
  };

  it("labels its controls in Hindi, with the numbers in the right places", () => {
    render(
      <I18nProvider initial="hi">
        <Reader name="a.pdf" document={document} onOpen={vi.fn()} onClose={vi.fn()} />
      </I18nProvider>,
    );

    expect(screen.getByRole("button", { name: "बंद करें" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "ज़ूम बढ़ाएँ" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "अगला पृष्ठ" })).toBeInTheDocument();
    expect(screen.getByRole("textbox", { name: "पृष्ठ संख्या" })).toHaveValue("1");
    expect(screen.getByRole("option", { name: "पूरा पृष्ठ" })).toBeInTheDocument();
    expect(screen.getByText("/ 3")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Close" })).not.toBeInTheDocument();
  });

  it("words the find bar in Hindi", () => {
    render(
      <I18nProvider initial="hi">
        <Reader name="a.pdf" document={document} onOpen={vi.fn()} onClose={vi.fn()} />
      </I18nProvider>,
    );

    fireEvent.click(screen.getByRole("button", { name: "खोजें" }));
    fireEvent.change(screen.getByRole("searchbox", { name: "दस्तावेज़ में खोजें" }), {
      target: { value: "zzz" },
    });

    expect(screen.getByRole("button", { name: "अगला परिणाम" })).toBeDisabled();
  });
});

describe("the bundled font", () => {
  const css = read("src/styles.css");

  it("is declared for Devanagari only, so that it is not loaded for anything else", () => {
    const faces = css.match(/@font-face\s*\{[^}]*\}/gu) ?? [];
    expect(faces.length).toBeGreaterThanOrEqual(2);
    for (const face of faces) {
      expect(face).toContain('font-family: "Noto Sans Devanagari"');
      expect(face).toMatch(/unicode-range:\s*U\+0900-097F/u);
      expect(face).toContain("font-display: swap");
    }
  });

  it("points at font files that are installed, and nothing remote", () => {
    const urls = [...css.matchAll(/url\("([^"]+)"\)/gu)].map((match) => match[1] ?? "");
    expect(urls.length).toBeGreaterThanOrEqual(2);
    for (const url of urls) {
      expect(url).toMatch(/^@fontsource\/noto-sans-devanagari\/files\/.+\.woff2$/u);
      expect(existsSync(inProject(`node_modules/${url}`)), url).toBe(true);
    }
  });

  it("is in the font stack ahead of the system's Noto", () => {
    const stack = /font-family:\s*system-ui,([^;]+);/u.exec(css)?.[1] ?? "";
    expect(stack.indexOf("Noto Sans Devanagari")).toBeGreaterThanOrEqual(0);
    expect(stack.indexOf("Noto Sans Devanagari")).toBeLessThan(stack.indexOf('"Noto Sans"'));
  });

  it("can be loaded under the app's content security policy", () => {
    const config = JSON.parse(read("src-tauri/tauri.conf.json")) as {
      app: { security: { csp: string } };
    };
    const policy = config.app.security.csp;
    expect(policy).toContain("default-src 'self'");
    expect(policy).not.toMatch(/font-src/u);
    // Vite would otherwise inline small assets as data: URLs, which this policy refuses.
    expect(read("vite.config.ts")).toContain("assetsInlineLimit: 0");
  });
});
