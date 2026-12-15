import { describe, expect, it } from "vitest";
import {
  CSS_PIXELS_PER_PDF_UNIT,
  MAX_ZOOM,
  MIN_ZOOM,
  describeZoom,
  factorOf,
  pageCssWidth,
  stepZoom,
  type ZoomMode,
} from "./zoom";

const page = { width: 600, height: 800 };
const actual = 600 * CSS_PIXELS_PER_PDF_UNIT; // 800
const width = (mode: ZoomMode, view = { width: 1032, height: 700 }) =>
  pageCssWidth(mode, page, view, 16);

describe("pageCssWidth", () => {
  it("automatic shows actual size, shrinking to fit a narrow window but never growing", () => {
    expect(width({ kind: "auto" })).toBe(actual);
    expect(width({ kind: "auto" }, { width: 432, height: 700 })).toBe(400);
  });

  it("fit width fills the window, up or down", () => {
    expect(width({ kind: "fit-width" }, { width: 1032, height: 700 })).toBe(1000);
    expect(width({ kind: "fit-width" }, { width: 432, height: 700 })).toBe(400);
  });

  it("fit page keeps a whole page in view, whichever of width and height is tighter", () => {
    // Room is 668 high, so the page may be 501 wide (3:4), narrower than the 1000 available.
    expect(width({ kind: "fit-page" })).toBeCloseTo(501);
    expect(width({ kind: "fit-page" }, { width: 232, height: 2000 })).toBe(200);
  });

  it("custom is a fraction of actual size", () => {
    expect(width({ kind: "custom", factor: 1.5 })).toBe(actual * 1.5);
    expect(width({ kind: "actual" })).toBe(actual);
  });

  it("never leaves the zoom range, however the mode asks", () => {
    expect(width({ kind: "custom", factor: 100 })).toBe(actual * MAX_ZOOM);
    expect(width({ kind: "custom", factor: 0.001 })).toBe(actual * MIN_ZOOM);
    expect(width({ kind: "fit-width" }, { width: 20_000, height: 700 })).toBe(actual * MAX_ZOOM);
    expect(width({ kind: "fit-width" }, { width: 40, height: 700 })).toBe(actual * MIN_ZOOM);
  });

  it("uses actual size until the window has been measured", () => {
    for (const kind of ["auto", "fit-width", "fit-page", "actual"] as const) {
      expect(width({ kind }, { width: 0, height: 0 })).toBe(actual);
    }
  });
});

describe("factorOf", () => {
  it("is the inverse of a custom zoom", () => {
    expect(factorOf(width({ kind: "custom", factor: 1.25 }), page)).toBeCloseTo(1.25);
  });
});

describe("stepZoom", () => {
  it("moves to the next step in either direction", () => {
    expect(stepZoom(1, 1)).toBe(1.25);
    expect(stepZoom(1, -1)).toBe(0.75);
  });

  it("moves past a value that sits between steps", () => {
    expect(stepZoom(1.1, 1)).toBe(1.25);
    expect(stepZoom(1.1, -1)).toBe(1);
  });

  it("treats a value a hair off a step as being on it", () => {
    expect(stepZoom(1.0004, 1)).toBe(1.25);
    expect(stepZoom(0.9996, -1)).toBe(0.75);
  });

  it("stops at the ends of the range", () => {
    expect(stepZoom(MAX_ZOOM, 1)).toBe(MAX_ZOOM);
    expect(stepZoom(MIN_ZOOM, -1)).toBe(MIN_ZOOM);
    expect(stepZoom(10, 1)).toBe(MAX_ZOOM);
    expect(stepZoom(0.01, -1)).toBe(MIN_ZOOM);
  });
});

describe("describeZoom", () => {
  it("rounds to a whole percent", () => {
    expect(describeZoom(1.2849)).toBe("128%");
  });
});
