import { describe, expect, it } from "vitest";
import { MAX_CANVAS_PIXELS } from "../pdf/limits";
import { OVERSCAN_PAGES, WINDOW_PIXEL_BUDGET } from "./budget";
import {
  anchorAt,
  buildLayout,
  canvasPixels,
  currentPage,
  pageAt,
  renderWindow,
  scrollTopFor,
  topOf,
  visibleRange,
  type PageBox,
} from "./layout";

const GAP = 10;
const PADDING = 20;
const uniform = (count: number, box: PageBox = { width: 80, height: 100 }) =>
  buildLayout(
    Array.from({ length: count }, () => box),
    GAP,
    PADDING,
  );

// Ten pages 100 high: page n spans 20 + 110(n-1) to 120 + 110(n-1); the content is 1,110 high.
const ten = uniform(10);
const options = { overscan: 2, pixelBudget: Infinity, pixelRatio: 1 };

describe("buildLayout", () => {
  it("stacks the pages with gaps and padding", () => {
    expect(Array.from(ten.tops)).toEqual([20, 130, 240, 350, 460, 570, 680, 790, 900, 1010, 1130]);
    expect(ten.height).toBe(1130);
    expect(ten.maxWidth).toBe(80);
  });

  it("handles pages of different heights", () => {
    const mixed = buildLayout(
      [
        { width: 10, height: 50 },
        { width: 30, height: 200 },
        { width: 20, height: 70 },
      ],
      GAP,
      PADDING,
    );

    expect(Array.from(mixed.tops)).toEqual([20, 80, 290, 380]);
    expect(mixed.maxWidth).toBe(30);
  });
});

describe("pageAt", () => {
  it.each([
    [-50, 1],
    [0, 1],
    [20, 1],
    [119, 1],
    [125, 1], // in the gap: the page above
    [130, 2],
    [1000, 9],
    [1010, 10],
    [99_999, 10],
  ])("finds the page at height %i", (y, page) => {
    expect(pageAt(ten, y)).toBe(page);
  });
});

describe("visibleRange", () => {
  it("covers the pages the viewport touches", () => {
    expect(visibleRange(ten, 0, 250)).toEqual({ first: 1, last: 3 });
    expect(visibleRange(ten, 460, 100)).toEqual({ first: 5, last: 5 });
  });

  it("does not count a page that starts exactly at the bottom edge", () => {
    expect(visibleRange(ten, 0, 220)).toEqual({ first: 1, last: 2 });
  });

  it("skips a page that has scrolled out above the viewport", () => {
    // 121 is in the gap under page 1; the viewport reaches page 2 only.
    expect(visibleRange(ten, 121, 100)).toEqual({ first: 2, last: 2 });
  });

  it("copes with a viewport past the end of the content", () => {
    expect(visibleRange(ten, 1130, 600)).toEqual({ first: 10, last: 10 });
  });
});

describe("currentPage", () => {
  it("is the page with most of itself on screen", () => {
    expect(currentPage(ten, 70, 100)).toBe(1); // 50 of page 1, 40 of page 2
    expect(currentPage(ten, 90, 100)).toBe(2); // 30 of page 1, 60 of page 2
  });

  it("is the first page at the top and the last page at the bottom", () => {
    expect(currentPage(ten, 0, 600)).toBe(1);
    // With room below the last page, it can be scrolled to the top, and then it is the one in view.
    const roomy = buildLayout(ten.boxes, GAP, PADDING, 500);
    expect(roomy.height).toBe(ten.height + 500);
    expect(currentPage(roomy, topOf(roomy, 10), 600)).toBe(10);
  });

  it("prefers the earlier page when two are equally visible", () => {
    expect(currentPage(ten, 75, 100)).toBe(1); // 45 and 45
  });
});

describe("renderWindow", () => {
  it("adds the overscan on both sides of the visible pages", () => {
    expect(renderWindow(ten, 460, 100, options)).toEqual({ first: 3, last: 7 });
  });

  it("is cut short by the ends of the document", () => {
    expect(renderWindow(ten, 0, 100, options)).toEqual({ first: 1, last: 3 });
    expect(renderWindow(ten, 1100, 100, options)).toEqual({ first: 8, last: 10 });
  });

  it("stops adding pages once the pixel budget is spent", () => {
    // Each page is 8,000 pixels: the visible one plus one more.
    expect(renderWindow(ten, 460, 100, { ...options, pixelBudget: 16_000 })).toEqual({
      first: 5,
      last: 6,
    });
  });

  it("always includes the visible pages, even when they exceed the budget", () => {
    expect(renderWindow(ten, 0, 250, { ...options, pixelBudget: 1 })).toEqual({
      first: 1,
      last: 3,
    });
  });

  it("counts the pixels of high-resolution screens", () => {
    expect(canvasPixels({ width: 80, height: 100 }, 2)).toBe(32_000);
    expect(canvasPixels({ width: 20_000, height: 20_000 }, 2)).toBe(MAX_CANVAS_PIXELS);
  });

  it("keeps a bounded window in a very long document", () => {
    const long = uniform(100_000, { width: 800, height: 1100 });

    const middle = renderWindow(long, topOf(long, 50_000) + 300, 700, {
      overscan: OVERSCAN_PAGES,
      pixelBudget: WINDOW_PIXEL_BUDGET,
      pixelRatio: 2,
    });

    // Two visible pages, and as many more as the 32 Mpx budget allows (3.5 Mpx a page at 2×).
    expect(middle.first).toBeLessThanOrEqual(50_000);
    expect(middle.last).toBeGreaterThanOrEqual(50_001);
    expect(middle.last - middle.first + 1).toBeLessThanOrEqual(2 + 2 * OVERSCAN_PAGES);
    let pixels = 0;
    for (let page = middle.first; page <= middle.last; page++) {
      pixels += canvasPixels({ width: 800, height: 1100 }, 2);
    }
    expect(pixels).toBeLessThanOrEqual(WINDOW_PIXEL_BUDGET);
  });

  it("holds the budget for pages large enough to hit the canvas cap", () => {
    const huge = uniform(50, { width: 4000, height: 4000 });

    const window = renderWindow(huge, topOf(huge, 20), 1000, {
      overscan: 2,
      pixelBudget: WINDOW_PIXEL_BUDGET,
      pixelRatio: 1,
    });

    // 16 Mpx a page: the visible page and one more fill the 32 Mpx budget.
    expect(window.last - window.first + 1).toBe(2);
  });
});

describe("anchors", () => {
  it("name a place by page and fraction, so that it survives a new layout", () => {
    const anchor = anchorAt(ten, 70);
    expect(anchor).toEqual({ page: 1, fraction: 0.5 });

    const bigger = uniform(10, { width: 160, height: 200 });
    expect(scrollTopFor(bigger, anchor)).toBe(20 + 100);
  });

  it("put the start of the document at the very top, margin included", () => {
    expect(scrollTopFor(ten, anchorAt(ten, 0))).toBe(0);
    expect(scrollTopFor(ten, anchorAt(ten, 5))).toBe(0);
  });

  it("clamp the gap below a page to that page's bottom", () => {
    expect(anchorAt(ten, 125)).toEqual({ page: 1, fraction: 1 });
  });

  it("round-trip within one layout", () => {
    for (const y of [37, 130, 555.5, 1100]) {
      const back = scrollTopFor(ten, anchorAt(ten, y));
      expect(Math.abs(back - y)).toBeLessThan(1e-9);
    }
  });
});
