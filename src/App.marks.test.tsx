import { clearMocks, mockIPC, mockWindows } from "@tauri-apps/api/mocks";
import { act, cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Annotations, Highlight, NewHighlight } from "./annotations";
import { App } from "./App";
import { openPdf, type PdfDocument } from "./pdf/pdfDocument";
import { stubViewport } from "./test/viewport";

// jsdom cannot draw, so PDF.js is replaced here.
vi.mock("./pdf/pdfDocument", async (original) => ({
  ...(await original<typeof import("./pdf/pdfDocument")>()),
  openPdf: vi.fn(),
}));

const FINGERPRINT = "a".repeat(64);

const pdf: PdfDocument = {
  pageCount: 3,
  pageSize: () => Promise.resolve({ width: 200, height: 300 }),
  renderPage: () => ({ done: Promise.resolve(), cancel: () => undefined }),
  pageText: () => Promise.resolve({ runs: [] }),
  renderTextLayer: (_page, container) => {
    container.innerHTML = "<span>synthetic words</span>";
    return { done: Promise.resolve(), cancel: () => undefined };
  },
  outline: () => Promise.resolve([]),
  close: () => Promise.resolve(),
};

/** Stands in for the Rust side's store. */
let stored: Annotations;
let calls: [string, unknown][];
/** Commands that fail, and what they fail with. */
let failures: Partial<Record<string, string>>;
let restoreViewport: () => void;

beforeEach(() => {
  restoreViewport = stubViewport({ pages: { width: 800, height: 600 } });
  stored = { bookmarks: [], highlights: [] };
  calls = [];
  failures = {};
  vi.stubGlobal("isTauri", true);
  mockWindows("main");
  mockIPC(
    (command, payload) => {
      calls.push([command, payload]);
      const failure = failures[command];
      if (failure) {
        // eslint-disable-next-line @typescript-eslint/only-throw-error -- the Rust side rejects with a plain value
        throw failure;
      }
      switch (command) {
        case "pick_document":
          return { id: 1, name: "notes.pdf", sizeBytes: 8, fingerprint: FINGERPRINT };
        case "read_document":
          return new ArrayBuffer(8);
        case "recent_documents":
          return [];
        case "list_annotations":
          return structuredClone(stored);
        case "create_highlight":
          return { id: 7, ...(payload as { highlight: NewHighlight }).highlight };
        case "export_annotations":
          return { bookmarks: 1, highlights: 2 };
        case "import_annotations":
          stored.bookmarks = [3];
          return { bookmarks: 1, highlights: 0 };
        default:
          return null;
      }
    },
    { shouldMockEvents: true },
  );
  vi.spyOn(console, "error").mockImplementation(() => undefined);
  vi.mocked(openPdf).mockResolvedValue(pdf);
});

afterEach(async () => {
  cleanup();
  await new Promise((resolve) => setTimeout(resolve));
  clearMocks();
  Reflect.deleteProperty(Range.prototype, "getClientRects");
  restoreViewport();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

const button = (name: string | RegExp) => screen.getByRole("button", { name });
const panel = () => screen.getByRole("complementary", { name: "Bookmarks and highlights" });
const sent = (command: string) =>
  calls.filter(([name]) => name === command).map(([, payload]) => payload);

async function settle() {
  await act(() => new Promise((resolve) => setTimeout(resolve)));
}

async function click(name: string | RegExp) {
  fireEvent.click(button(name));
  await settle();
}

async function key(pressed: string) {
  fireEvent.keyDown(window, { key: pressed });
  await settle();
}

async function open() {
  render(<App />);
  await click("Open a PDF");
  await screen.findByRole("heading", { level: 1, name: "notes.pdf" });
  await settle();
}

const highlight: Highlight = {
  id: 4,
  page: 2,
  quote: "an earlier passage",
  rects: [{ x: 10, y: 20, width: 30, height: 10 }],
};

describe("bookmarks", () => {
  it("are added and removed for the page being read", async () => {
    await open();
    expect(button("Bookmark")).toHaveAttribute("aria-pressed", "false");

    await click("Bookmark");
    expect(button("Bookmark")).toHaveAttribute("aria-pressed", "true");

    await key("b");
    expect(button("Bookmark")).toHaveAttribute("aria-pressed", "false");
    expect(sent("set_page_bookmark")).toEqual([
      { document: FINGERPRINT, page: 1, bookmarked: true },
      { document: FINGERPRINT, page: 1, bookmarked: false },
    ]);
  });

  it("are listed, and lead back to their page", async () => {
    stored.bookmarks = [3];
    await open();

    await key("m");
    fireEvent.click(within(panel()).getByRole("button", { name: "Page 3" }));
    await settle();

    expect(screen.getByRole("textbox", { name: "Page number" })).toHaveValue("3");
    await click("Remove the bookmark on page 3");
    expect(panel()).toHaveTextContent("No bookmarks yet");
  });

  it("are not shown as saved when saving fails", async () => {
    failures.set_page_bookmark = "no";
    await open();

    await click("Bookmark");

    expect(button("Bookmark")).toHaveAttribute("aria-pressed", "false");
    expect(screen.getByRole("alert")).toHaveTextContent("could not be saved");
  });

  it("that cannot be read leave the document readable", async () => {
    failures.list_annotations = "no";
    await open();

    expect(screen.getByRole("alert")).toHaveTextContent("You can still read the document");
    expect(screen.getByRole("img", { name: "Page 1 of 3" })).toBeInTheDocument();
  });
});

describe("highlights", () => {
  it("are drawn over their page and can be removed", async () => {
    stored.highlights = [highlight];
    await open();
    expect(document.querySelectorAll('[data-page="2"] .mark')).toHaveLength(1);

    await click("Marks");
    await click("Remove the highlight “an earlier passage” on page 2");

    expect(document.querySelector(".mark")).toBeNull();
    expect(sent("delete_highlight")).toEqual([{ id: 4 }]);
  });

  it("are made from the selected text", async () => {
    Range.prototype.getClientRects = () => [new DOMRect(0, 0, 40, 10)] as unknown as DOMRectList;
    vi.spyOn(Element.prototype, "getBoundingClientRect").mockReturnValue(
      new DOMRect(0, 0, 400, 600),
    );
    await open();
    const words = document.querySelector('[data-page="1"] .textLayer span')?.firstChild;
    const range = document.createRange();
    range.setStart(words as Node, 0);
    range.setEnd(words as Node, 9);
    window.getSelection()?.removeAllRanges();
    window.getSelection()?.addRange(range);

    await key("h");

    expect(sent("create_highlight")).toMatchObject([
      { document: FINGERPRINT, highlight: { page: 1, quote: "synthetic" } },
    ]);
    expect(document.querySelectorAll('[data-page="1"] .mark')).toHaveLength(1);
    expect(window.getSelection()?.rangeCount).toBe(0);
  });

  it("ask for a selection when there is none", async () => {
    await open();

    await click("Highlight");

    expect(screen.getByText("Select some text on a page first, then highlight it.")).toBeVisible();
    expect(sent("create_highlight")).toEqual([]);
  });
});

describe("export and import", () => {
  it("exports the open document from the reader, and reads the marks again after an import", async () => {
    await open();
    await click("Marks");

    await click("Export…");
    expect(panel()).toHaveTextContent("Exported 1 bookmark and 2 highlights.");
    expect(sent("export_annotations")).toEqual([{ document: FINGERPRINT }]);

    await click("Import…");
    expect(panel()).toHaveTextContent("Added 1 bookmark and 0 highlights.");
    expect(within(panel()).getByRole("button", { name: "Page 3" })).toBeInTheDocument();
  });

  it("exports everything from the home screen", async () => {
    render(<App />);

    await click("Export bookmarks and highlights…");

    expect(sent("export_annotations")).toEqual([{ document: null }]);
  });

  it("says why an import was refused", async () => {
    failures.import_annotations = "notAnnotations";
    render(<App />);

    await click("Import bookmarks and highlights…");

    expect(screen.getByRole("alert")).toHaveTextContent("not an Azaadee export");
  });
});
