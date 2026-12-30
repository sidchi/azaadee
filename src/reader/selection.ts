import type { NewHighlight } from "../annotations";
import type { Rect } from "../pdf/textTypes";

/** How a page is drawn: CSS pixels per PDF unit. */
export type ScaleOf = (page: number) => number | undefined;

/**
 * Joins the boxes of neighbouring pieces of text on the same line, so that a highlighted line is one
 * stripe rather than one per word, with no gaps between them.
 */
export function mergeLines(rects: readonly Rect[]): Rect[] {
  const merged: Rect[] = [];
  for (const rect of rects) {
    const last = merged.at(-1);
    if (last && sameLine(last, rect)) {
      const x = Math.min(last.x, rect.x);
      const y = Math.min(last.y, rect.y);
      merged[merged.length - 1] = {
        x,
        y,
        width: Math.max(last.x + last.width, rect.x + rect.width) - x,
        height: Math.max(last.y + last.height, rect.y + rect.height) - y,
      };
    } else {
      merged.push(rect);
    }
  }
  return merged;
}

/** Overlapping by most of their height, and no further apart than a wide space. */
function sameLine(a: Rect, b: Rect): boolean {
  const height = Math.min(a.height, b.height);
  const overlap = Math.min(a.y + a.height, b.y + b.height) - Math.max(a.y, b.y);
  const gap = Math.max(a.x, b.x) - Math.min(a.x + a.width, b.x + b.width);
  return overlap > height / 2 && gap <= height;
}

/** The selected part of one page's text layer: its boxes in client pixels, and its words. */
function selectedIn(layer: Element, range: Range): { boxes: DOMRect[]; quote: string } {
  const walker = layer.ownerDocument.createTreeWalker(
    layer,
    NodeFilter.SHOW_TEXT | NodeFilter.SHOW_ELEMENT,
  );
  const boxes: DOMRect[] = [];
  let quote = "";
  let lineEnded = false;
  for (let node = walker.nextNode(); node; node = walker.nextNode()) {
    if (node.nodeName === "BR") {
      lineEnded = true;
      continue;
    }
    if (!(node instanceof Text) || !range.intersectsNode(node)) {
      continue;
    }
    const start = node === range.startContainer ? range.startOffset : 0;
    const end = node === range.endContainer ? range.endOffset : node.length;
    if (start >= end) {
      continue;
    }
    const part = layer.ownerDocument.createRange();
    part.setStart(node, start);
    part.setEnd(node, end);
    boxes.push(...part.getClientRects());
    quote += (lineEnded && quote ? " " : "") + node.data.slice(start, end);
    lineEnded = false;
  }
  return { boxes, quote: quote.replace(/\s+/g, " ").trim() };
}

/**
 * The highlights that would cover what is selected, one for each page it touches. Measured from what is
 * on screen, so it is exactly what the reader saw selected, and converted to PDF units, so that it stays
 * there at any zoom. Text outside `container`'s pages is ignored.
 */
export function highlightsFromSelection(
  selection: Selection | null,
  container: Element,
  scaleOf: ScaleOf,
): NewHighlight[] {
  if (!selection || selection.isCollapsed || selection.rangeCount === 0) {
    return [];
  }
  const range = selection.getRangeAt(0);
  const highlights: NewHighlight[] = [];
  for (const slot of container.querySelectorAll<HTMLElement>(".page-slot")) {
    const layer = slot.querySelector(".textLayer");
    const page = Number(slot.dataset.page);
    const scale = scaleOf(page);
    if (!layer || !scale || !range.intersectsNode(layer)) {
      continue;
    }
    const { boxes, quote } = selectedIn(layer, range);
    const bounds = slot.getBoundingClientRect();
    const rects: Rect[] = [];
    for (const box of boxes) {
      // Text can hang over the edge of its page; what is off the page cannot be highlighted.
      const left = Math.max(box.left, bounds.left);
      const top = Math.max(box.top, bounds.top);
      const width = Math.min(box.right, bounds.right) - left;
      const height = Math.min(box.bottom, bounds.bottom) - top;
      if (width > 0 && height > 0) {
        rects.push({
          x: (left - bounds.left) / scale,
          y: (top - bounds.top) / scale,
          width: width / scale,
          height: height / scale,
        });
      }
    }
    if (rects.length > 0) {
      highlights.push({ page, rects: mergeLines(rects), quote });
    }
  }
  return highlights;
}
