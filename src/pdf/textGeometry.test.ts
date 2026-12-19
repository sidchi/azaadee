import { describe, expect, it } from "vitest";
import { multiply, runBox, toMatrix, type Matrix } from "./textGeometry";

// A 200 × 300 page at scale 1: PDF y runs upwards, the screen's runs downwards.
const upright: Matrix = [1, 0, 0, -1, 0, 300];

describe("runBox", () => {
  it("puts horizontal text where it is drawn, with y measured from the top", () => {
    // 12 point text whose baseline starts at (20, 250), 60 units wide.
    const box = runBox(upright, [12, 0, 0, 12, 20, 250], 60, 12);

    expect(box).toEqual({ x: 20, y: 38, width: 60, height: 12, horizontal: true });
  });

  it("handles text turned a quarter turn", () => {
    // Text running upwards from (50, 100): the box is tall and narrow.
    const box = runBox(upright, [0, 12, -12, 0, 50, 100], 60, 12);

    expect(box.horizontal).toBe(false);
    expect(box.width).toBeCloseTo(12);
    expect(box.height).toBeCloseTo(60);
    expect(box.y).toBeCloseTo(140);
  });

  it("follows a rotated page", () => {
    // A page turned 90°: the viewport swaps the axes.
    const rotated: Matrix = [0, 1, 1, 0, 0, 0];
    const box = runBox(rotated, [12, 0, 0, 12, 20, 250], 60, 12);

    expect(box.horizontal).toBe(false);
  });
});

describe("multiply", () => {
  it("applies the first matrix and then the second", () => {
    const moved = multiply([1, 0, 0, 1, 10, 20], [2, 0, 0, 2, 0, 0]);
    expect(moved).toEqual([2, 0, 0, 2, 10, 20]);
  });
});

describe("toMatrix", () => {
  it("passes six numbers through and falls back to the identity otherwise", () => {
    expect(toMatrix([1, 2, 3, 4, 5, 6])).toEqual([1, 2, 3, 4, 5, 6]);
    expect(toMatrix([1, 2, 3])).toEqual([1, 0, 0, 1, 0, 0]);
    expect(toMatrix([1, 2, 3, 4, 5, Number.NaN])).toEqual([1, 0, 0, 1, 0, 0]);
  });
});
