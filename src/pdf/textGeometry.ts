import type { Rect } from "./textTypes";

export type Matrix = readonly [number, number, number, number, number, number];

/** A matrix from PDF.js, which types them as plain arrays. Anything but six numbers is the identity. */
export function toMatrix(values: readonly number[]): Matrix {
  const [a, b, c, d, e, f] = values;
  return values.length === 6 && [a, b, c, d, e, f].every(Number.isFinite)
    ? [a ?? 1, b ?? 0, c ?? 0, d ?? 1, e ?? 0, f ?? 0]
    : [1, 0, 0, 1, 0, 0];
}

/** `first` applied, then `second`, in PDF.js's row-vector convention (`Util.transform`). */
export function multiply(second: Matrix, first: Matrix): Matrix {
  return [
    second[0] * first[0] + second[2] * first[1],
    second[1] * first[0] + second[3] * first[1],
    second[0] * first[2] + second[2] * first[3],
    second[1] * first[2] + second[3] * first[3],
    second[0] * first[4] + second[2] * first[5] + second[4],
    second[1] * first[4] + second[3] * first[5] + second[5],
  ];
}

/**
 * The box a run of text covers on the displayed page.
 *
 * `item` is the run's matrix from `getTextContent` (its scale is the font size, its translation the start
 * of the baseline), `width` and `height` are its advance and font height, and `viewport` is the page's
 * viewport matrix at scale 1, which flips the y axis and applies the page's rotation.
 */
export function runBox(
  viewport: Matrix,
  item: Matrix,
  width: number,
  height: number,
): Rect & { horizontal: boolean } {
  const toPage = multiply(viewport, item);
  const along = Math.hypot(item[0], item[1]) || 1;
  const up = Math.hypot(item[2], item[3]) || 1;
  // Unit vectors of the text direction and of "up" in the font, taken to the displayed page.
  const ux = toPage[0] / along;
  const uy = toPage[1] / along;
  const vx = toPage[2] / up;
  const vy = toPage[3] / up;
  const ox = toPage[4];
  const oy = toPage[5];
  const xs = [ox, ox + ux * width, ox + vx * height, ox + ux * width + vx * height];
  const ys = [oy, oy + uy * width, oy + vy * height, oy + uy * width + vy * height];
  const x = Math.min(...xs);
  const y = Math.min(...ys);
  return {
    x,
    y,
    width: Math.max(...xs) - x,
    height: Math.max(...ys) - y,
    horizontal: Math.abs(uy) < Math.abs(ux) * 0.01,
  };
}
