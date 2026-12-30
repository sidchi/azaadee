import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { highlightsFromSelection, mergeLines } from "./selection";

const box = (x: number, y: number, width: number, height = 10) => ({ x, y, width, height });

describe("mergeLines", () => {
  it("joins words on one line, including the space between them", () => {
    expect(mergeLines([box(0, 0, 30), box(34, 1, 20)])).toEqual([box(0, 0, 54, 11)]);
  });

  it("keeps separate lines separate", () => {
    expect(mergeLines([box(0, 0, 30), box(0, 14, 30)])).toHaveLength(2);
  });

  it("does not bridge the gap between columns", () => {
    expect(mergeLines([box(0, 0, 30), box(100, 0, 30)])).toHaveLength(2);
  });

  it("has nothing to do with nothing", () => {
    expect(mergeLines([])).toEqual([]);
  });
});

/*
 * jsdom does no layout, so boxes are invented: each character is 10 px wide, a span's `data-x` and
 * `data-y` say where it starts, and a page slot's say where the page is.
 */
function at(element: Element | null | undefined, name: "x" | "y"): number {
  return Number(element instanceof HTMLElement ? element.dataset[name] : 0);
}

beforeEach(() => {
  Range.prototype.getClientRects = function (this: Range) {
    const span = this.startContainer.parentElement;
    const rect = new DOMRect(
      at(span, "x") + 10 * this.startOffset,
      at(span, "y"),
      10 * (this.endOffset - this.startOffset),
      20,
    );
    return [rect] as unknown as DOMRectList;
  };
  vi.spyOn(Element.prototype, "getBoundingClientRect").mockImplementation(function (this: Element) {
    return new DOMRect(at(this, "x"), at(this, "y"), 400, 600);
  });
});

afterEach(() => {
  Reflect.deleteProperty(Range.prototype, "getClientRects");
  vi.restoreAllMocks();
  document.body.replaceChildren();
});

const span = (text: string, x: number, y: number) =>
  `<span data-x="${String(x)}" data-y="${String(y)}">${text}</span>`;

/** Two pages, the second 700 px down, each with a text layer as PDF.js lays it out. */
function twoPages() {
  const container = document.createElement("div");
  container.innerHTML = `
    <div class="page-slot" data-page="1" data-x="100" data-y="0"><div class="textLayer">${
      span("free", 120, 40) + "<br>" + span("reader", 120, 80)
    }</div></div>
    <div class="page-slot" data-page="2" data-x="100" data-y="700"><div class="textLayer">${span(
      "offline",
      120,
      740,
    )}</div></div>`.replace(/\n\s*/g, "");
  document.body.append(container);
  const text = (index: number) => {
    const node = container.querySelectorAll("span")[index]?.firstChild;
    if (!node) {
      throw new Error("no such span");
    }
    return node;
  };
  return { container, text };
}

function select(start: Node, startOffset: number, end: Node, endOffset: number) {
  const range = document.createRange();
  range.setStart(start, startOffset);
  range.setEnd(end, endOffset);
  const selection = window.getSelection();
  selection?.removeAllRanges();
  selection?.addRange(range);
  return selection;
}

const twice = () => 2;

describe("highlightsFromSelection", () => {
  it("measures the selected characters from the page's corner, in PDF units", () => {
    const { container, text } = twoPages();

    const found = highlightsFromSelection(select(text(0), 1, text(0), 3), container, twice);

    expect(found).toEqual([
      { page: 1, rects: [{ x: 15, y: 20, width: 10, height: 10 }], quote: "re" },
    ]);
  });

  it("makes one highlight per page, and a space where a line ended", () => {
    const { container, text } = twoPages();

    const found = highlightsFromSelection(select(text(0), 0, text(2), 3), container, twice);

    expect(found.map(({ page, quote }) => [page, quote])).toEqual([
      [1, "free reader"],
      [2, "off"],
    ]);
    expect(found[0]?.rects).toHaveLength(2);
    expect(found[1]?.rects).toEqual([{ x: 10, y: 20, width: 15, height: 10 }]);
  });

  it("leaves out a page where the selection only reaches the edge", () => {
    const { container, text } = twoPages();

    const found = highlightsFromSelection(select(text(1), 0, text(2), 0), container, twice);

    expect(found.map(({ page }) => page)).toEqual([1]);
  });

  it("finds nothing without a selection, or with only text outside the pages", () => {
    const { container, text } = twoPages();
    const outside = document.createTextNode("Toolbar");
    document.body.prepend(outside);

    expect(highlightsFromSelection(null, container, twice)).toEqual([]);
    expect(highlightsFromSelection(select(text(0), 2, text(0), 2), container, twice)).toEqual([]);
    expect(highlightsFromSelection(select(outside, 0, outside, 4), container, twice)).toEqual([]);
  });
});
