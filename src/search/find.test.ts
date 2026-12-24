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

describe("fold, for Indic text", () => {
  it("treats a precomposed nukta letter and its two-character form as the same", () => {
    // U+095B (ज़) is defined as ज (U+091C) followed by a nukta (U+093C).
    expect(fold("\u095b").text).toBe(fold("\u091c\u093c").text);
    expect(fold("\u095b").text).toBe("\u091c");
  });

  it("finds a word typed without nuktas in a text that has them, and the other way round", () => {
    const withNukta = "\u0906\u095b\u093e\u0926\u0940"; // आज़ादी
    const without = "\u0906\u091c\u093e\u0926\u0940"; // आजादी
    expect(fold(withNukta).text).toBe(fold(without).text);
  });

  it("counts a dropped nukta as part of the letter before it", () => {
    const folded = fold("\u091c\u093c\u093e"); // ज़ा: the nukta is index 1
    expect(folded.text).toBe("\u091c\u093e");
    expect([folded.starts[0], folded.ends[0]]).toEqual([0, 2]);
    expect([folded.starts[1], folded.ends[1]]).toEqual([2, 3]);
  });

  it("reads candrabindu as anusvara", () => {
    expect(fold("\u092e\u093e\u0901").text).toBe(fold("\u092e\u093e\u0902").text); // माँ, मां
  });

  it("ignores joiners, which only choose a letter shape", () => {
    const joined = "\u0915\u094d\u200d\u0937"; // क्‍ष with a joiner
    expect(fold(joined).text).toBe("\u0915\u094d\u0937");
    expect(fold("a\u200cb").text).toBe("ab");
  });

  it("decomposes two-part vowel signs in the same way however they were stored", () => {
    // Bengali ো (U+09CB) is canonically ে (U+09C7) followed by া (U+09BE).
    expect(fold("\u09cb").text).toBe(fold("\u09c7\u09be").text);
  });

  it("reads digits of Indic and Arabic scripts as 0-9", () => {
    expect(fold("\u0968\u0966\u0968\u096c").text).toBe("2026"); // २०२६
    expect(fold("\u09e7\u0be8\u0c69\u0d6a").text).toBe("1234"); // Bengali, Tamil, Telugu, Malayalam
    expect(fold("\u0660\u0669").text).toBe("09"); // Arabic-Indic
  });

  it("leaves letters that differ alone", () => {
    // Anusvara and a conjunct nasal are different spellings (हिंदी and हिन्दी), not typos: not folded.
    expect(fold("\u0902").text).not.toBe(fold("\u0928\u094d").text);
    // Nothing that is not Indic is decomposed, so an accented letter stays whole.
    expect(fold("\u00e9").text).toBe("\u00e9");
  });
});

describe("findMatches, for Indic text", () => {
  const word = "\u0906\u095b\u093e\u0926\u0940"; // आज़ादी, 5 characters

  it("finds a word typed without its nukta and highlights the whole word", () => {
    const text = page(run(`${word} \u0939\u0948`, 0));

    const [match, ...rest] = findMatches(1, text, "\u0906\u091c\u093e\u0926\u0940");

    expect(rest).toEqual([]);
    expect([match?.start, match?.end]).toEqual([0, 5]);
    expect(match?.rects).toEqual([{ x: 0, y: 0, width: 50, height: 12 }]);
  });

  it("finds a word that has a nukta when the query has one, typed in either form", () => {
    const text = page(run(word, 0));

    expect(findMatches(1, text, "\u0906\u095b\u093e\u0926\u0940")).toHaveLength(1);
    expect(findMatches(1, text, "\u0906\u091c\u093c\u093e\u0926\u0940")).toHaveLength(1);
  });

  it("finds a Hindi year in a document that prints it in Devanagari digits", () => {
    const text = page(run("\u0938\u0928\u094d \u0968\u0966\u0968\u096c", 0));

    expect(findMatches(1, text, "2026")).toHaveLength(1);
    expect(findMatches(1, text, "\u0968\u0966\u0968\u096c")).toHaveLength(1);
  });

  it("finds a word split across two lines, as in Latin text", () => {
    const text = page(
      run("\u092d\u093e\u0930\u0924", 0, 0, { endsLine: true }),
      run("\u0926\u0947\u0936", 0, 20),
    );

    expect(findMatches(1, text, "\u092d\u093e\u0930\u0924 \u0926\u0947\u0936")).toHaveLength(1);
  });

  it("still tells different words apart", () => {
    const text = page(run("\u0915\u092e\u0932 \u0915\u0932", 0));

    expect(findMatches(1, text, "\u0915\u092e\u0932")).toHaveLength(1);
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
