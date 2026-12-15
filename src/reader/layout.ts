/**
 * Where each page sits in a continuous scroll, and which pages are worth drawing.
 *
 * Only a window of pages around the viewport has a canvas: for a 2,000-page file, the rest are just
 * numbers in `tops`. Pages are numbered from 1.
 */
import { MAX_CANVAS_PIXELS } from "../pdf/limits";

/** A page's box on screen, in CSS pixels. */
export interface PageBox {
  width: number;
  height: number;
}

export interface Layout {
  pageCount: number;
  boxes: readonly PageBox[];
  /** `tops[i]` is the top of page `i + 1`; the last entry is the end of the content. */
  tops: Float64Array;
  /** Total scrollable height, including any `endSpace`. */
  height: number;
  /** Width of the widest page. */
  maxWidth: number;
}

/**
 * `endSpace` extends the scrollable area below the last page, so that every page, the last included, can
 * be scrolled to the top of the window. Without it, "next page" would stop working near the end.
 */
export function buildLayout(
  boxes: readonly PageBox[],
  gap: number,
  padding: number,
  endSpace = 0,
): Layout {
  const tops = new Float64Array(boxes.length + 1);
  let y = padding;
  let maxWidth = 0;
  boxes.forEach((box, index) => {
    tops[index] = y;
    y += box.height + gap;
    maxWidth = Math.max(maxWidth, box.width);
  });
  const end = boxes.length === 0 ? 2 * padding : y - gap + padding;
  tops[boxes.length] = end;
  return { pageCount: boxes.length, boxes, tops, height: end + endSpace, maxWidth };
}

export function topOf(layout: Layout, page: number): number {
  return layout.tops[clampPage(layout, page) - 1] ?? 0;
}

export function clampPage(layout: Layout, page: number): number {
  return Math.min(Math.max(Math.trunc(page), 1), Math.max(layout.pageCount, 1));
}

function bottomOf(layout: Layout, page: number): number {
  return topOf(layout, page) + (layout.boxes[page - 1]?.height ?? 0);
}

/** The page that contains height `y`, or the one just above it if `y` falls in a gap. Binary search. */
export function pageAt(layout: Layout, y: number): number {
  let low = 1;
  let high = layout.pageCount;
  while (low < high) {
    const middle = Math.ceil((low + high) / 2);
    if (topOf(layout, middle) <= y) {
      low = middle;
    } else {
      high = middle - 1;
    }
  }
  return low;
}

/** The pages that intersect the viewport, or the nearest one if it shows only margin. */
export function visibleRange(
  layout: Layout,
  scrollTop: number,
  viewHeight: number,
): { first: number; last: number } {
  const first = pageAt(layout, scrollTop);
  let last = pageAt(layout, scrollTop + Math.max(viewHeight, 0));
  // A page below the viewport whose top is exactly on its edge is not visible.
  if (last > first && topOf(layout, last) >= scrollTop + viewHeight) {
    last--;
  }
  // The page found above might end before the viewport starts (the viewport begins in a gap).
  if (first < layout.pageCount && bottomOf(layout, first) <= scrollTop && last > first) {
    return { first: first + 1, last };
  }
  return { first, last };
}

/** The page with the most of itself on screen: the one the reader would say they are on. */
export function currentPage(layout: Layout, scrollTop: number, viewHeight: number): number {
  const { first, last } = visibleRange(layout, scrollTop, viewHeight);
  let best = first;
  let bestArea = -1;
  for (let page = first; page <= last; page++) {
    const top = Math.max(topOf(layout, page), scrollTop);
    const bottom = Math.min(bottomOf(layout, page), scrollTop + viewHeight);
    const area = bottom - top;
    if (area > bestArea) {
      best = page;
      bestArea = area;
    }
  }
  return best;
}

/** The pixels a page's canvas takes at `pixelRatio` (PDF.js output is capped, see `pageScale`). */
export function canvasPixels(box: PageBox, pixelRatio: number): number {
  return Math.min(MAX_CANVAS_PIXELS, box.width * box.height * pixelRatio * pixelRatio);
}

export interface WindowOptions {
  /** Pages to add beyond the visible ones, per side. */
  overscan: number;
  /** Stop adding pages once the canvases would exceed this many pixels. */
  pixelBudget: number;
  pixelRatio: number;
}

/**
 * The pages to keep drawn: every visible page, then up to `overscan` more on each side, nearest first
 * and alternating (below before above, since people read forwards), while the pixel budget allows.
 * The result is one contiguous range.
 */
export function renderWindow(
  layout: Layout,
  scrollTop: number,
  viewHeight: number,
  options: WindowOptions,
): { first: number; last: number } {
  let { first, last } = visibleRange(layout, scrollTop, viewHeight);
  let spent = 0;
  for (let page = first; page <= last; page++) {
    spent += canvasPixels(layout.boxes[page - 1] ?? { width: 0, height: 0 }, options.pixelRatio);
  }
  let below = 0;
  let above = 0;
  for (;;) {
    const canGrowBelow = below < options.overscan && last < layout.pageCount;
    const canGrowAbove = above < options.overscan && first > 1;
    if (!canGrowBelow && !canGrowAbove) {
      break;
    }
    // Take whichever side has had fewer, preferring below.
    const growBelow = canGrowBelow && (below <= above || !canGrowAbove);
    const page = growBelow ? last + 1 : first - 1;
    const cost = canvasPixels(
      layout.boxes[page - 1] ?? { width: 0, height: 0 },
      options.pixelRatio,
    );
    if (spent + cost > options.pixelBudget) {
      break;
    }
    spent += cost;
    if (growBelow) {
      last = page;
      below++;
    } else {
      first = page;
      above++;
    }
  }
  return { first, last };
}

/** A scroll position described independently of the layout, so that it survives a re-layout. */
export interface Anchor {
  page: number;
  /** How far down the page the viewport's top edge is, from 0 to 1. */
  fraction: number;
}

export function anchorAt(layout: Layout, scrollTop: number): Anchor {
  const page = pageAt(layout, scrollTop);
  const height = layout.boxes[page - 1]?.height ?? 0;
  const fraction = height > 0 ? (scrollTop - topOf(layout, page)) / height : 0;
  return { page, fraction: Math.min(Math.max(fraction, 0), 1) };
}

export function scrollTopFor(layout: Layout, anchor: Anchor): number {
  const page = clampPage(layout, anchor.page);
  // The very start of the document includes the margin above the first page.
  if (page === 1 && anchor.fraction === 0) {
    return 0;
  }
  return topOf(layout, page) + anchor.fraction * (layout.boxes[page - 1]?.height ?? 0);
}
