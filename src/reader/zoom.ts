/** How large pages are drawn. Pure functions, so that the rules can be tested without a browser. */

/** PDF units are 1/72 inch and CSS pixels 1/96 inch: this is "actual size". */
export const CSS_PIXELS_PER_PDF_UNIT = 96 / 72;

/** The zoom range, as a fraction of actual size. */
export const MIN_ZOOM = 0.25;
export const MAX_ZOOM = 4;
/** What the zoom buttons and keys step through. */
export const ZOOM_STEPS = [0.25, 0.5, 0.75, 1, 1.25, 1.5, 2, 3, 4] as const;

export interface Size {
  width: number;
  height: number;
}

/**
 * - `auto`: actual size, shrunk to fit the width when the window is narrower. The default.
 * - `fit-width` / `fit-page`: scaled up or down to the window.
 * - `actual`: 100%.
 * - `custom`: a fraction of actual size, from zooming in and out.
 */
export type ZoomMode =
  | { kind: "auto" }
  | { kind: "fit-width" }
  | { kind: "fit-page" }
  | { kind: "actual" }
  | { kind: "custom"; factor: number };

export function clampFactor(factor: number): number {
  return Math.min(Math.max(factor, MIN_ZOOM), MAX_ZOOM);
}

/**
 * How wide to draw a page, in CSS pixels. `page` is in PDF units; `view` is the visible area of the
 * scroll container, from which `padding` is kept clear on every side. Before the container has been
 * measured (zero width) pages are shown at actual size.
 */
export function pageCssWidth(mode: ZoomMode, page: Size, view: Size, padding: number): number {
  const actual = page.width * CSS_PIXELS_PER_PDF_UNIT;
  const measured = view.width > 0 && view.height > 0;
  const room: Size = measured
    ? {
        width: Math.max(view.width - 2 * padding, 1),
        height: Math.max(view.height - 2 * padding, 1),
      }
    : { width: Infinity, height: Infinity };

  let width: number;
  switch (mode.kind) {
    case "auto":
      width = Math.min(actual, room.width);
      break;
    case "fit-width":
      width = measured ? room.width : actual;
      break;
    case "fit-page":
      width = measured ? Math.min(room.width, (room.height * page.width) / page.height) : actual;
      break;
    case "actual":
      width = actual;
      break;
    case "custom":
      width = actual * mode.factor;
      break;
  }
  return Math.min(Math.max(width, actual * MIN_ZOOM), actual * MAX_ZOOM);
}

/** The zoom a page drawn `cssWidth` wide is at, as a fraction of actual size. */
export function factorOf(cssWidth: number, page: Size): number {
  return cssWidth / (page.width * CSS_PIXELS_PER_PDF_UNIT);
}

const EPSILON = 0.005;

/** The next zoom step above (`1`) or below (`-1`) `factor`, staying within the zoom range. */
export function stepZoom(factor: number, direction: 1 | -1): number {
  if (direction === 1) {
    return ZOOM_STEPS.find((step) => step > factor + EPSILON) ?? MAX_ZOOM;
  }
  for (let index = ZOOM_STEPS.length - 1; index >= 0; index--) {
    const step = ZOOM_STEPS[index];
    if (step !== undefined && step < factor - EPSILON) {
      return step;
    }
  }
  return MIN_ZOOM;
}

export function describeZoom(factor: number): string {
  return `${String(Math.round(factor * 100))}%`;
}
