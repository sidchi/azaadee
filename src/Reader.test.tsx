import { act, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { PageSize, PdfDocument } from "./pdf/pdfDocument";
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
  } = {},
) {
  const cancel = vi.fn();
  const renderPage = vi.fn<PdfDocument["renderPage"]>((page) => ({
    done: page === options.brokenPage ? Promise.reject(new Error("bad page")) : Promise.resolve(),
    cancel,
  }));
  const pageSize = vi.fn((page: number) =>
    Promise.resolve(options.pageSize?.(page) ?? { width: 200, height: 300 }),
  );
  const document: PdfDocument = {
    pageCount: options.pageCount ?? 5,
    pageSize,
    renderPage,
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
  return { ...view, renderPage, pageSize, cancel, drawn, widthsOf };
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
