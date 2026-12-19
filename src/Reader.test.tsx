import { act, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { OutlineEntry, PageSize, PageText, PdfDocument } from "./pdf/pdfDocument";
import { Reader } from "./Reader";
import { stubViewport } from "./test/viewport";

// jsdom does no layout, so the window is given a size: 800 × 600, with a 152 × 400 thumbnail strip.
// A test page is 200 × 300 PDF units, which "automatic" zoom shows at actual size: 266⅔ × 400 pixels.
// With 12 pixels between pages and 16 around them, page n starts at 16 + 412 (n - 1).
const PAGE_HEIGHT = 400;
const top = (page: number) => 16 + (PAGE_HEIGHT + 12) * (page - 1);

let restoreViewport: () => void;
beforeEach(() => {
  restoreViewport = stubViewport({
    pages: { width: 800, height: 600 },
    thumbnails: { width: 152, height: 400 },
  });
});
afterEach(() => {
  restoreViewport();
  vi.restoreAllMocks();
});

function setUp(
  options: {
    pageCount?: number;
    brokenPage?: number;
    pageSize?: (page: number) => PageSize;
    initialPage?: number;
    onPageChange?: (page: number) => void;
    text?: (page: number) => PageText;
    outline?: OutlineEntry[];
  } = {},
) {
  const cancel = vi.fn();
  const renderPage = vi.fn<PdfDocument["renderPage"]>((page) => ({
    done: page === options.brokenPage ? Promise.reject(new Error("bad page")) : Promise.resolve(),
    cancel,
  }));
  const renderTextLayer = vi.fn<PdfDocument["renderTextLayer"]>(() => ({
    done: Promise.resolve(),
    cancel: vi.fn(),
  }));
  const pageText = vi.fn((page: number) => Promise.resolve(options.text?.(page) ?? { runs: [] }));
  const pageSize = vi.fn((page: number) =>
    Promise.resolve(options.pageSize?.(page) ?? { width: 200, height: 300 }),
  );
  const document: PdfDocument = {
    pageCount: options.pageCount ?? 5,
    pageSize,
    renderPage,
    pageText,
    renderTextLayer,
    outline: () => Promise.resolve(options.outline ?? []),
    close: () => Promise.resolve(),
  };
  const view = render(
    <Reader
      name="a.pdf"
      document={document}
      initialPage={options.initialPage}
      onPageChange={options.onPageChange}
      onOpen={vi.fn()}
      onClose={vi.fn()}
    />,
  );
  const drawn = () => new Set(renderPage.mock.calls.map(([page]) => page));
  const widthsOf = (page: number) =>
    renderPage.mock.calls.filter(([drawnPage]) => drawnPage === page).map(([, , width]) => width);
  return { ...view, renderPage, renderTextLayer, pageText, pageSize, cancel, drawn, widthsOf };
}

/** Lets page sizes arrive, scroll events fire and the drawing that follows begin. */
async function settle() {
  await act(() => Promise.resolve());
  await act(() => Promise.resolve());
}

async function show(options?: Parameters<typeof setUp>[0]) {
  const view = setUp(options);
  await settle();
  return view;
}

const pages = () => screen.getByRole("region", { name: "Document pages" });
const field = () => screen.getByRole("textbox", { name: "Page number" });
const previous = () => screen.getByRole("button", { name: "Previous page" });
const next = () => screen.getByRole("button", { name: "Next page" });
const zoomReadout = () => screen.getByRole("status", { name: "Current zoom" });
const zoomMode = () => screen.getByRole<HTMLSelectElement>("combobox", { name: "Zoom mode" });

async function scrollTo(position: number) {
  await act(() => {
    pages().scrollTop = position;
    return Promise.resolve();
  });
  await settle();
}

describe("Reader: pages", () => {
  it("starts at the first page, with the pages in one scroll", async () => {
    const { drawn } = await show({ pageCount: 3 });

    expect(field()).toHaveValue("1");
    expect(pages().scrollTop).toBe(0);
    expect(screen.getByRole("img", { name: "Page 1 of 3" })).toBeInTheDocument();
    expect(screen.getByRole("img", { name: "Page 2 of 3" })).toBeInTheDocument();
    expect(drawn()).toEqual(new Set([1, 2, 3]));
    expect(previous()).toBeDisabled();
  });

  it("draws only the pages near the window, however long the document", async () => {
    const { drawn, pageSize } = await show({ pageCount: 20_000 });

    // Pages 1 and 2 are in view, and the overscan adds two more below.
    expect(drawn()).toEqual(new Set([1, 2, 3, 4]));
    expect(document.querySelectorAll("canvas")).toHaveLength(4);
    expect(pageSize.mock.calls.map(([page]) => page)).toEqual([1, 2, 3, 4]);
    // The scroll is as tall as all 20,000 pages, though only four of them exist.
    expect(parseFloat((pages().firstElementChild as HTMLElement).style.height)).toBeGreaterThan(
      8e6,
    );
  });

  it("follows the scroll, cancelling and dropping pages that leave the window", async () => {
    const { drawn, cancel } = await show({ pageCount: 1000 });

    await scrollTo(top(500));

    expect(field()).toHaveValue("500");
    expect(screen.getByRole("img", { name: "Page 500 of 1000" })).toBeInTheDocument();
    expect(screen.queryByRole("img", { name: "Page 1 of 1000" })).not.toBeInTheDocument();
    expect(drawn().has(498)).toBe(true);
    expect(drawn().has(503)).toBe(true);
    expect(drawn().has(100)).toBe(false);
    expect(document.querySelectorAll("canvas").length).toBeLessThanOrEqual(6);
    expect(cancel).toHaveBeenCalled();
  });

  it("steps with the buttons", async () => {
    await show({ pageCount: 3 });

    fireEvent.click(next());
    await settle();

    expect(pages().scrollTop).toBeCloseTo(top(2));
    expect(field()).toHaveValue("2");
    expect(previous()).toBeEnabled();

    fireEvent.click(previous());
    await settle();

    expect(pages().scrollTop).toBe(0);
    expect(field()).toHaveValue("1");
  });

  it("can scroll the last page to the top, so that stepping works to the end", async () => {
    await show({ pageCount: 3 });

    fireEvent.click(next());
    await settle();
    fireEvent.click(next());
    await settle();

    expect(field()).toHaveValue("3");
    expect(pages().scrollTop).toBeCloseTo(top(3));
    expect(next()).toBeDisabled();
  });

  it("steps with the arrow and page keys, and jumps with Home and End", async () => {
    await show({ pageCount: 4 });

    fireEvent.keyDown(window, { key: "ArrowLeft" });
    await settle();
    expect(field()).toHaveValue("1");
    fireEvent.keyDown(window, { key: "PageDown" });
    await settle();
    fireEvent.keyDown(window, { key: "ArrowRight" });
    await settle();
    expect(field()).toHaveValue("3");
    fireEvent.keyDown(window, { key: "PageUp" });
    await settle();
    expect(field()).toHaveValue("2");
    fireEvent.keyDown(window, { key: "End" });
    await settle();
    expect(field()).toHaveValue("4");
    fireEvent.keyDown(window, { key: "Home" });
    await settle();
    expect(field()).toHaveValue("1");
  });

  it.each([
    ["4", "4"],
    ["99", "5"],
    ["-3", "1"],
    ["two", "1"],
    ["", "1"],
  ])("handles %j typed as a page number", async (typed, expected) => {
    await show();

    fireEvent.change(field(), { target: { value: typed } });
    fireEvent.submit(field());
    await settle();

    expect(field()).toHaveValue(expected);
  });

  it("does not turn pages while the page number is being edited", async () => {
    await show();

    fireEvent.keyDown(field(), { key: "ArrowRight" });
    await settle();

    expect(field()).toHaveValue("1");
  });

  it("says so when a page cannot be drawn, and tries again when it is scrolled back to", async () => {
    vi.spyOn(console, "error").mockImplementation(() => undefined);
    const { renderPage } = await show({ pageCount: 8, brokenPage: 1 });
    expect(await screen.findByRole("alert")).toHaveTextContent("Page 1 is damaged");
    const attempts = () => renderPage.mock.calls.filter(([page]) => page === 1).length;
    expect(attempts()).toBe(1);

    await scrollTo(top(8));
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
    await scrollTo(0);

    expect(await screen.findByRole("alert")).toHaveTextContent("Page 1 is damaged");
    expect(attempts()).toBe(2);
  });

  it("keeps the reader's place when a page turns out taller than assumed", async () => {
    // Pages are assumed to be like the first until they are read. Page 8 is half as tall again.
    const { drawn } = await show({
      pageCount: 10,
      pageSize: (page) => ({ width: 200, height: page === 8 ? 600 : 300 }),
    });
    expect(drawn().has(8)).toBe(false);

    await scrollTo(top(10));

    // Page 8 grew by 400 pixels once its size arrived, and page 10 is still at the top of the window.
    expect(field()).toHaveValue("10");
    expect(pages().scrollTop).toBeCloseTo(top(10) + 400);
  });
});

describe("Reader: zoom", () => {
  it("starts at actual size, shrunk only if the window is narrower", async () => {
    const { widthsOf } = await show();

    expect(widthsOf(1)).toEqual([267]);
    expect(zoomReadout()).toHaveTextContent("100%");
    expect(zoomMode().value).toBe("auto");
  });

  it("steps through the zoom levels with the buttons and keys", async () => {
    const { widthsOf } = await show();

    fireEvent.click(screen.getByRole("button", { name: "Zoom in" }));
    await settle();
    expect(zoomReadout()).toHaveTextContent("125%");
    expect(zoomMode().value).toBe("custom");
    expect(zoomMode().selectedOptions[0]).toHaveTextContent("125%");
    expect(widthsOf(1).at(-1)).toBe(333);

    fireEvent.keyDown(window, { key: "-" });
    fireEvent.keyDown(window, { key: "-" });
    await settle();
    expect(zoomReadout()).toHaveTextContent("75%");

    fireEvent.keyDown(window, { key: "+", ctrlKey: true });
    fireEvent.keyDown(window, { key: "0" });
    await settle();
    expect(zoomReadout()).toHaveTextContent("100%");
    expect(zoomMode().value).toBe("actual");
  });

  it("stops at the ends of the zoom range", async () => {
    await show();

    for (let press = 0; press < 12; press++) {
      fireEvent.keyDown(window, { key: "+" });
    }
    await settle();
    expect(zoomReadout()).toHaveTextContent("400%");

    for (let press = 0; press < 12; press++) {
      fireEvent.keyDown(window, { key: "-" });
    }
    await settle();
    expect(zoomReadout()).toHaveTextContent("25%");
  });

  it("fits the width or the whole page", async () => {
    const { widthsOf } = await show();

    fireEvent.change(zoomMode(), { target: { value: "fit-width" } });
    await settle();
    expect(widthsOf(1).at(-1)).toBe(768); // 800 less 16 either side
    expect(zoomReadout()).toHaveTextContent("288%");

    fireEvent.keyDown(window, { key: "p" });
    await settle();
    expect(widthsOf(1).at(-1)).toBe(379); // 568 high at 2:3
    expect(zoomMode().value).toBe("fit-page");

    fireEvent.keyDown(window, { key: "w" });
    await settle();
    expect(zoomMode().value).toBe("fit-width");
    fireEvent.keyDown(window, { key: "a" });
    await settle();
    expect(zoomMode().value).toBe("auto");
  });

  it("zooms with Ctrl and the wheel, and leaves the plain wheel to scroll", async () => {
    await show();

    expect(fireEvent.wheel(pages(), { deltaY: -50 })).toBe(true);
    expect(fireEvent.wheel(pages(), { deltaY: -50, ctrlKey: true })).toBe(false);
    await settle();

    expect(zoomReadout()).toHaveTextContent("128%");

    fireEvent.wheel(pages(), { deltaY: 5000, ctrlKey: true });
    await settle();
    // One notch is limited, so that a fast wheel cannot jump across the whole range.
    expect(zoomReadout()).toHaveTextContent("100%");
  });

  it("keeps the same place in the document when zooming", async () => {
    await show({ pageCount: 6 });
    await scrollTo(top(3) + 200); // halfway down page 3

    fireEvent.keyDown(window, { key: "+" });
    await settle();

    // Pages are now 500 high: page 3 starts at 16 + 2 × 512, and the viewport is half way down it.
    expect(pages().scrollTop).toBeCloseTo(16 + 2 * 512 + 250);
  });

  it("does not zoom while a form control has the keys", async () => {
    await show();

    fireEvent.keyDown(field(), { key: "+" });
    await settle();

    expect(zoomReadout()).toHaveTextContent("100%");
  });
});

describe("Reader: thumbnails", () => {
  const strip = () => screen.getByRole("region", { name: "Thumbnails" });
  const toggle = () => screen.getByRole("button", { name: "Thumbnails" });

  it("are hidden until asked for, by button or by key", async () => {
    await show();
    expect(screen.queryByRole("region", { name: "Thumbnails" })).not.toBeInTheDocument();
    expect(toggle()).toHaveAttribute("aria-pressed", "false");

    fireEvent.click(toggle());
    await settle();
    expect(strip()).toBeInTheDocument();
    expect(toggle()).toHaveAttribute("aria-pressed", "true");

    fireEvent.keyDown(window, { key: "t" });
    expect(screen.queryByRole("region", { name: "Thumbnails" })).not.toBeInTheDocument();
  });

  it("show only the pages near the strip's window, drawn small", async () => {
    const { widthsOf } = await show({ pageCount: 5000 });

    fireEvent.click(toggle());
    await settle();

    // 212 pixels a thumbnail, 400 visible: pages 1 and 2, and two more beyond.
    const buttons = within(strip()).getAllByRole("button");
    expect(buttons.map((button) => button.getAttribute("aria-label"))).toEqual([
      "Go to page 1",
      "Go to page 2",
      "Go to page 3",
      "Go to page 4",
    ]);
    expect(widthsOf(1)).toContain(120);
  });

  it("mark the current page, and go to a page when clicked", async () => {
    await show({ pageCount: 6 });
    fireEvent.click(toggle());
    await settle();
    const current = () =>
      within(strip())
        .getAllByRole("button")
        .filter((button) => button.getAttribute("aria-current") === "page")
        .map((button) => button.getAttribute("aria-label"));
    expect(current()).toEqual(["Go to page 1"]);

    fireEvent.click(within(strip()).getByRole("button", { name: "Go to page 3" }));
    await settle();

    expect(pages().scrollTop).toBeCloseTo(top(3));
    expect(field()).toHaveValue("3");
    expect(current()).toEqual(["Go to page 3"]);
  });

  it("scroll to keep the current page's thumbnail in view", async () => {
    await show({ pageCount: 100 });
    fireEvent.click(toggle());
    await settle();

    await scrollTo(top(60));

    expect(within(strip()).getByRole("button", { name: "Go to page 60" })).toHaveAttribute(
      "aria-current",
      "page",
    );
    // 212 a thumbnail from 8: page 60 starts at 8 + 59 × 220 = 12988, and is centred in 400.
    expect(strip().scrollTop).toBeGreaterThan(12_000);
  });
});

describe("Reader: resuming", () => {
  it("opens at the page it is given, drawing that page and not the first", async () => {
    const { drawn } = await show({ pageCount: 1000, initialPage: 500 });

    expect(pages().scrollTop).toBeCloseTo(top(500));
    expect(field()).toHaveValue("500");
    expect(drawn().has(500)).toBe(true);
    expect(drawn().has(100)).toBe(false);
  });

  it("can open at the last page", async () => {
    await show({ pageCount: 5, initialPage: 5 });

    expect(pages().scrollTop).toBeCloseTo(top(5));
    expect(field()).toHaveValue("5");
  });

  it("opens at the nearest page if the saved one does not exist", async () => {
    await show({ pageCount: 3, initialPage: 40 });

    expect(field()).toHaveValue("3");
  });

  it("reports the page being read as the reader scrolls", async () => {
    const onPageChange = vi.fn();
    await show({ pageCount: 50, onPageChange });

    await scrollTo(top(20));

    expect(onPageChange).toHaveBeenLastCalledWith(20);
  });

  it("never reports the first page while restoring a later one", async () => {
    const onPageChange = vi.fn();
    await show({ pageCount: 50, initialPage: 30, onPageChange });

    expect(onPageChange).not.toHaveBeenCalledWith(1);
  });
});

/** A page whose text is one run, 10 PDF units per character, 20 units from the left and 100 from the top. */
function textOf(content: (page: number) => string | undefined) {
  return (page: number): PageText => {
    const text = content(page);
    return {
      runs: text
        ? [
            {
              text,
              x: 20,
              y: 100,
              width: text.length * 10,
              height: 12,
              horizontal: true,
              endsLine: false,
            },
          ]
        : [],
    };
  };
}

describe("Reader: selectable text", () => {
  it("lays invisible text over each drawn page at the page's width", async () => {
    const { renderTextLayer } = await show({ pageCount: 3 });

    const drawnPages = renderTextLayer.mock.calls.map(([page]) => page).sort();
    expect(drawnPages).toEqual([1, 2, 3]);
    expect(renderTextLayer.mock.calls[0]?.[2]).toBe(267);
    expect(document.querySelectorAll(".page-slot .textLayer")).toHaveLength(3);
  });

  it("does not lay text over pages far from the window", async () => {
    const { renderTextLayer } = await show({ pageCount: 20_000 });

    expect(new Set(renderTextLayer.mock.calls.map(([page]) => page))).toEqual(
      new Set([1, 2, 3, 4]),
    );
  });
});

describe("Reader: search", () => {
  // Pages 2 and 4 say "alpha"; page 4 says it twice. At 4/3 scale a match starts 26⅔ pixels in.
  const text = textOf((page) =>
    page === 2 ? "an alpha" : page === 4 ? "alpha beta Alpha" : undefined,
  );
  const box = () => screen.getByRole("searchbox", { name: "Search in document" });
  const result = () => screen.getByRole("status", { name: "Search result" });
  const highlights = () => [...document.querySelectorAll<HTMLElement>(".highlight")];
  const selectedHighlights = () => highlights().filter((node) => node.dataset.selected === "true");

  beforeEach(() => {
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  async function search(query: string) {
    fireEvent.change(box(), { target: { value: query } });
    await act(() => vi.advanceTimersByTimeAsync(300));
    await settle();
  }

  async function open(options: Parameters<typeof setUp>[0] = {}) {
    const view = await show({ text, ...options });
    fireEvent.keyDown(window, { key: "f", ctrlKey: true });
    return view;
  }

  it("opens on Ctrl+F or the Search button, ready to type, and closes on Escape", async () => {
    await show({ text });
    expect(screen.queryByRole("search")).not.toBeInTheDocument();

    fireEvent.keyDown(window, { key: "f", metaKey: true });
    expect(screen.getByRole("search")).toBeInTheDocument();
    expect(box()).toHaveFocus();

    fireEvent.keyDown(box(), { key: "Escape" });
    expect(screen.queryByRole("search")).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "Search" }));
    expect(box()).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Close search" }));
    expect(screen.queryByRole("search")).not.toBeInTheDocument();
  });

  it("does not treat typing in the box as reader shortcuts", async () => {
    await open();

    fireEvent.keyDown(box(), { key: "t" });
    fireEvent.keyDown(box(), { key: "End" });

    expect(screen.queryByRole("region", { name: "Thumbnails" })).not.toBeInTheDocument();
    expect(field()).toHaveValue("1");
  });

  it("finds matches on every page, whatever the case, and counts them", async () => {
    await open();

    await search("ALPHA");

    expect(result()).toHaveTextContent("1 of 3");
  });

  it("waits for a pause in typing before searching", async () => {
    const { pageText } = await open();

    fireEvent.change(box(), { target: { value: "al" } });
    await act(() => vi.advanceTimersByTimeAsync(100));
    fireEvent.change(box(), { target: { value: "alp" } });
    await act(() => vi.advanceTimersByTimeAsync(100));
    expect(pageText).not.toHaveBeenCalled();

    await act(() => vi.advanceTimersByTimeAsync(300));
    await settle();
    expect(pageText).toHaveBeenCalled();
  });

  it("highlights matches on the pages in view, and the selected one differently", async () => {
    await open();

    await search("alpha");

    // Only page 2 is within the window of 5 short pages' first screens; page 4's matches are drawn too,
    // since the overscan covers it. Page 2 has one match, page 4 two.
    expect(highlights()).toHaveLength(3);
    expect(selectedHighlights()).toHaveLength(1);
    const [selected] = selectedHighlights();
    expect(selected?.closest(".page-slot")).toHaveAttribute("data-page", "2");
    // "an alpha": the match starts at the third character, 20 units + 30, at a scale of 4/3.
    expect(parseFloat(selected?.style.left ?? "")).toBeCloseTo((20 + 30) * (4 / 3));
    expect(parseFloat(selected?.style.top ?? "")).toBeCloseTo(100 * (4 / 3));
    expect(parseFloat(selected?.style.width ?? "")).toBeCloseTo(50 * (4 / 3));
  });

  it("steps through matches with Enter and Shift+Enter, wrapping at both ends", async () => {
    await open();
    await search("alpha");

    fireEvent.keyDown(box(), { key: "Enter" });
    expect(result()).toHaveTextContent("2 of 3");
    fireEvent.keyDown(box(), { key: "Enter" });
    expect(result()).toHaveTextContent("3 of 3");
    fireEvent.keyDown(box(), { key: "Enter" });
    expect(result()).toHaveTextContent("1 of 3");
    fireEvent.keyDown(box(), { key: "Enter", shiftKey: true });
    expect(result()).toHaveTextContent("3 of 3");
    fireEvent.click(screen.getByRole("button", { name: "Previous match" }));
    expect(result()).toHaveTextContent("2 of 3");
    fireEvent.click(screen.getByRole("button", { name: "Next match" }));
    expect(result()).toHaveTextContent("3 of 3");
  });

  it("scrolls to a match that is out of view, and leaves the scroll alone when it is in view", async () => {
    await open({ pageCount: 8 });
    await search("alpha");
    // The first match is on page 2, already in view, so nothing moved.
    expect(pages().scrollTop).toBe(0);

    fireEvent.keyDown(box(), { key: "Enter" });
    await settle();
    // The second match is on page 4: its line sits 100 × 4/3 below the page's top, and is placed a third
    // of the way down the window.
    expect(pages().scrollTop).toBeCloseTo(top(4) + 100 * (4 / 3) - 200);
    expect(field()).toHaveValue("4");
  });

  it("says when nothing matches, and offers no stepping", async () => {
    await open();

    await search("zeta");

    expect(result()).toHaveTextContent("No matches");
    expect(highlights()).toHaveLength(0);
    expect(screen.getByRole("button", { name: "Next match" })).toBeDisabled();
  });

  it("shows progress while the pages are still being read", async () => {
    const pageText = vi.fn((page: number) =>
      page <= 2 ? Promise.resolve(text(page)) : new Promise<PageText>(() => undefined),
    );
    // The shared helper's text source always settles, so this builds its own, which stalls on page 3.
    const view = render(
      <Reader
        name="a.pdf"
        document={{
          pageCount: 6,
          pageSize: () => Promise.resolve({ width: 200, height: 300 }),
          renderPage: () => ({ done: Promise.resolve(), cancel: vi.fn() }),
          renderTextLayer: () => ({ done: Promise.resolve(), cancel: vi.fn() }),
          outline: () => Promise.resolve([]),
          pageText,
          close: () => Promise.resolve(),
        }}
        onOpen={vi.fn()}
        onClose={vi.fn()}
      />,
    );
    await settle();
    fireEvent.keyDown(window, { key: "f", ctrlKey: true });

    await search("nothing here");

    expect(result()).toHaveTextContent("Searching… 2 of 6 pages");
    view.unmount();
  });

  it("keeps searching after a page whose text cannot be read", async () => {
    vi.spyOn(console, "error").mockImplementation(() => undefined);
    const { pageText } = await open();
    pageText.mockImplementation((page) =>
      page === 1 ? Promise.reject(new Error("damaged")) : Promise.resolve(text(page)),
    );

    await search("alpha");

    expect(result()).toHaveTextContent("1 of 3");
  });

  it("stops at 5,000 matches and says there may be more", async () => {
    const many = textOf(() => "a ".repeat(6000));
    await open({ pageCount: 3, text: many });

    await search("a");

    expect(result()).toHaveTextContent("1 of 5000+");
  });

  it("clears the highlights when the search is closed", async () => {
    await open();
    await search("alpha");
    expect(highlights().length).toBeGreaterThan(0);

    fireEvent.keyDown(box(), { key: "Escape" });

    expect(highlights()).toHaveLength(0);
  });

  it("stops highlighting when the text is cleared, without waiting for the pause", async () => {
    await open();
    await search("alpha");

    fireEvent.change(box(), { target: { value: "" } });

    expect(highlights()).toHaveLength(0);
    expect(result()).toHaveTextContent("");
  });
});

describe("Reader: outline", () => {
  const outline: OutlineEntry[] = [
    {
      title: "Part I",
      page: 2,
      children: [{ title: "Chapter 1", page: 4, children: [] }],
    },
    { title: "Elsewhere", page: null, children: [] },
  ];

  it("has no Outline button for a document without one", async () => {
    await show();

    expect(screen.queryByRole("button", { name: "Outline" })).not.toBeInTheDocument();
    fireEvent.keyDown(window, { key: "o" });
    expect(screen.queryByRole("navigation", { name: "Outline" })).not.toBeInTheDocument();
  });

  it("lists the entries, nested, and goes to the page an entry points to", async () => {
    await show({ outline });

    fireEvent.click(screen.getByRole("button", { name: "Outline" }));
    const panel = screen.getByRole("navigation", { name: "Outline" });
    expect(within(panel).getAllByRole("listitem")).toHaveLength(3);

    fireEvent.click(within(panel).getByRole("button", { name: "Chapter 1" }));
    await settle();

    expect(pages().scrollTop).toBeCloseTo(top(4));
    expect(field()).toHaveValue("4");
  });

  it("shows entries that point outside the document, but disabled", async () => {
    await show({ outline });
    fireEvent.keyDown(window, { key: "o" });

    expect(screen.getByRole("button", { name: "Elsewhere" })).toBeDisabled();
  });

  it("shares the side panel with the thumbnails", async () => {
    await show({ outline });

    fireEvent.keyDown(window, { key: "o" });
    fireEvent.keyDown(window, { key: "t" });
    expect(screen.queryByRole("navigation", { name: "Outline" })).not.toBeInTheDocument();
    expect(screen.getByRole("region", { name: "Thumbnails" })).toBeInTheDocument();

    fireEvent.keyDown(window, { key: "o" });
    expect(screen.queryByRole("region", { name: "Thumbnails" })).not.toBeInTheDocument();
    fireEvent.keyDown(window, { key: "o" });
    expect(screen.queryByRole("navigation", { name: "Outline" })).not.toBeInTheDocument();
  });
});
