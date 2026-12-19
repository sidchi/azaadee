import { describe, expect, it } from "vitest";
import type { PageText, TextRun } from "../pdf/textTypes";
import { findMatches, fold, pageString } from "./find";

/** A run 10 units wide per character, so that positions are easy to check by eye. */
function run(text: string, x: number, y = 0, extra: Partial<TextRun> = {}): TextRun {
  return {
    text,
    x,
    y,
    width: text.length * 10,
    height: 12,
    horizontal: true,
    endsLine: false,
    ...extra,
  };
}
const page = (...runs: TextRun[]): PageText => ({ runs });

describe("fold", () => {
  it("ignores case and collapses white space, keeping a way back to the original", () => {
    const folded = fold("Ab \n\t C");

    expect(folded.text).toBe("ab c");
    // The space stands for the three white-space four white-space characters at 2..6.
    expect([folded.starts[2], folded.ends[2]]).toEqual([2, 6]);
    expect([folded.starts[3], folded.ends[3]]).toEqual([6, 7]);
  });

  it("drops soft hyphens, which are invisible", () => {
    expect(fold("co\u00adop").text).toBe("coop");
  });

  it("keeps the map straight when lower-casing makes a character longer", () => {
    const folded = fold("\u0130x"); // İ lower-cases to "i" and a combining dot
    expect(folded.text.length).toBe(folded.starts.length);
    expect(folded.text.endsWith("x")).toBe(true);
    expect(folded.ends.at(-1)).toBe(2);
  });

  it("counts astral characters as one", () => {
    const folded = fold("a\u{1d49c}b"); // a mathematical script A, two UTF-16 units
    expect(folded.text).toBe("a\u{1d49c}b".toLowerCase());
    expect(folded.ends.at(-1)).toBe(4);
  });
});

describe("pageString", () => {
  it("joins runs as they are, and adds a space where a line ends", () => {
    const { text, starts } = pageString([
      run("Hello", 0, 0, { endsLine: true }),
      run("world", 0, 20),
    ]);

    expect(text).toBe("Hello world");
    expect(starts).toEqual([0, 6]);
  });

  it("does not add a second space after one the PDF already has", () => {
    expect(pageString([run("a ", 0, 0, { endsLine: true }), run("b", 0, 20)]).text).toBe("a b");
  });
});

describe("findMatches", () => {
  it("finds every occurrence, whatever the case, in reading order", () => {
    const matches = findMatches(3, page(run("Rain in the rain", 0)), "RAIN");

    expect(matches.map((match) => [match.page, match.start, match.end])).toEqual([
      [3, 0, 4],
      [3, 12, 16],
    ]);
  });

  it("highlights only the part of a run that matched", () => {
    const [match] = findMatches(1, page(run("abcdef", 100, 50)), "cd");

    expect(match?.rects).toEqual([{ x: 120, y: 50, width: 20, height: 12 }]);
  });

  it("finds a phrase that crosses runs and lines, with one rectangle for each run", () => {
    const text = page(run("the quick", 10, 0, { endsLine: true }), run("brown fox", 10, 20));
    const [match] = findMatches(1, text, "quick  brown");

    expect(match?.rects).toEqual([
      { x: 50, y: 0, width: 50, height: 12 },
      { x: 10, y: 20, width: 50, height: 12 },
    ]);
  });

  it("finds words a PDF has split into pieces", () => {
    expect(findMatches(1, page(run("Pay", 0), run("ment", 30)), "payment")).toHaveLength(1);
  });

  it("does not report overlapping matches", () => {
    expect(findMatches(1, page(run("aaaa", 0)), "aa")).toHaveLength(2);
  });

  it("highlights whole runs when the text is at an angle", () => {
    const sideways = run("abcdef", 5, 5, { horizontal: false, width: 12, height: 60 });
    const [match] = findMatches(1, page(sideways), "cd");

    expect(match?.rects).toEqual([{ x: 5, y: 5, width: 12, height: 60 }]);
  });

  it("honours the limit, and an empty or blank query matches nothing", () => {
    const text = page(run("a a a a", 0));

    expect(findMatches(1, text, "a", 2)).toHaveLength(2);
    expect(findMatches(1, text, "a", 0)).toEqual([]);
    expect(findMatches(1, text, "")).toEqual([]);
    expect(findMatches(1, text, "  \n ")).toEqual([]);
  });

  it("matches non-Latin text", () => {
    const [match] = findMatches(1, page(run("नमस्ते दुनिया", 0)), "दुनिया");

    expect(match).toMatchObject({ start: 7, end: 13 });
  });
});
