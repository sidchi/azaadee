/**
 * Finding text on a page, and where it sits.
 *
 * Matching is by Unicode code point, ignores case, and treats any run of white space (including a line
 * break, which a PDF does not store as a character) as one space. Indic text is normalized as well (see
 * `fold`), so that the different ways of typing and printing the same Hindi word find each other.
 */
import type { PageText, Rect, TextRun } from "../pdf/textTypes";

export interface Match {
  /** Numbered from 1. */
  page: number;
  /** The characters of the page's text (see `pageString`) that matched. */
  start: number;
  end: number;
  /** Where to highlight, one rectangle per run the match touches. */
  rects: readonly Rect[];
}

/** Text with a map from each of its characters back to the text it was made from. */
export interface Folded {
  text: string;
  /** `starts[i]` and `ends[i]` delimit the original characters that produced `text[i]`. */
  starts: number[];
  ends: number[];
}

const SOFT_HYPHEN = "\u00ad";
const WHITE_SPACE = /\s/u;
/** Zero-width joiner and non-joiner: they pick a letter shape in Indic scripts (and Persian) but are not letters. */
const JOINERS = new Set(["\u200c", "\u200d"]);
/** The dot below a letter (क़ ज़ ड़ फ़). Typed or printed inconsistently, and rarely what tells two words apart. */
const NUKTAS = new Set(["\u093c", "\u09bc", "\u0a3c", "\u0abc", "\u0b3c", "\u0cbc"]);
const CANDRABINDU = "\u0901";
const ANUSVARA = "\u0902";
const INDIC_BLOCKS = [0x0900, 0x0dff] as const;
/** The code point of the digit zero in each script whose digits readers type as 0-9. */
const DIGIT_ZEROS = [
  0x0660, 0x06f0, 0x0966, 0x09e6, 0x0a66, 0x0ae6, 0x0b66, 0x0be6, 0x0c66, 0x0ce6, 0x0d66,
];

function asciiDigit(codePoint: number): string | null {
  for (const zero of DIGIT_ZEROS) {
    if (codePoint >= zero && codePoint <= zero + 9) {
      return String(codePoint - zero);
    }
  }
  return null;
}

/**
 * What one character counts as when matching. Latin is lower-cased. Indic text is decomposed (so that a
 * precomposed क़ and क followed by a nukta are the same, as are the two spellings of Bengali ো) and the
 * candrabindu is read as the anusvara, which is how the two are interchanged in everyday Hindi (माँ, मां).
 * Digits of Indic and Arabic scripts become 0-9, so "2026" finds "२०२६".
 */
function foldCharacter(character: string): string {
  const codePoint = character.codePointAt(0) ?? 0;
  const digit = asciiDigit(codePoint);
  if (digit !== null) {
    return digit;
  }
  if (codePoint >= INDIC_BLOCKS[0] && codePoint <= INDIC_BLOCKS[1]) {
    return character.normalize("NFD").replace(CANDRABINDU, ANUSVARA);
  }
  return character.toLowerCase();
}

/**
 * Makes text comparable and remembers where each character came from: lower-cases, collapses white space
 * to one space, drops soft hyphens, joiners and nuktas, and applies the Indic rules of `foldCharacter`.
 * A dropped joiner or nukta is counted as part of the character before it, so that a match that ends on
 * that character highlights it whole.
 */
export function fold(source: string): Folded {
  const folded: Folded = { text: "", starts: [], ends: [] };
  let index = 0;
  let inSpace = false;
  const extendPrevious = () => {
    if (folded.ends.length > 0) {
      folded.ends[folded.ends.length - 1] = index;
    }
  };
  for (const character of source) {
    const start = index;
    index += character.length;
    if (character === SOFT_HYPHEN) {
      continue;
    }
    if (JOINERS.has(character)) {
      extendPrevious();
      continue;
    }
    if (WHITE_SPACE.test(character)) {
      if (inSpace) {
        folded.ends[folded.ends.length - 1] = index;
      } else {
        folded.text += " ";
        folded.starts.push(start);
        folded.ends.push(index);
        inSpace = true;
      }
      continue;
    }
    inSpace = false;
    // Folding can change the length (the Turkish dotted capital I becomes two characters, क़ becomes two).
    for (const unit of foldCharacter(character)) {
      if (NUKTAS.has(unit)) {
        extendPrevious();
        continue;
      }
      folded.text += unit;
      for (let i = 0; i < unit.length; i++) {
        folded.starts.push(start);
        folded.ends.push(index);
      }
    }
  }
  return folded;
}

/** The text of a page as a reader would read it, and where each run begins in it. */
export function pageString(runs: readonly TextRun[]): { text: string; starts: number[] } {
  let text = "";
  const starts: number[] = [];
  for (const run of runs) {
    starts.push(text.length);
    text += run.text;
    if (run.endsLine && !/\s$/u.test(run.text)) {
      text += " ";
    }
  }
  return { text, starts };
}

function rectsFor(runs: readonly TextRun[], starts: readonly number[], from: number, to: number) {
  const rects: Rect[] = [];
  runs.forEach((run, index) => {
    const runStart = starts[index] ?? 0;
    const length = run.text.length;
    const a = Math.max(from, runStart) - runStart;
    const b = Math.min(to, runStart + length) - runStart;
    if (length === 0 || b <= a) {
      return;
    }
    if (run.horizontal) {
      rects.push({
        x: run.x + (run.width * a) / length,
        y: run.y,
        width: (run.width * (b - a)) / length,
        height: run.height,
      });
    } else {
      rects.push({ x: run.x, y: run.y, width: run.width, height: run.height });
    }
  });
  return rects;
}

/** Every non-overlapping occurrence of `query` on a page, in reading order, at most `limit` of them. */
export function findMatches(
  page: number,
  text: PageText,
  query: string,
  limit = Infinity,
): Match[] {
  const needle = fold(query.trim()).text;
  if (needle === "" || limit <= 0) {
    return [];
  }
  const { text: raw, starts } = pageString(text.runs);
  const haystack = fold(raw);
  const matches: Match[] = [];
  let from = 0;
  while (matches.length < limit) {
    const at = haystack.text.indexOf(needle, from);
    if (at < 0) {
      break;
    }
    const last = at + needle.length - 1;
    const start = haystack.starts[at] ?? 0;
    const end = haystack.ends[last] ?? raw.length;
    matches.push({ page, start, end, rects: rectsFor(text.runs, starts, start, end) });
    from = at + needle.length;
  }
  return matches;
}
