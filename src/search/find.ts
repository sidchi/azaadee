/**
 * Finding text on a page, and where it sits.
 *
 * Matching is by Unicode code point, ignores case, and treats any run of white space (including a line
 * break, which a PDF does not store as a character) as one space. Indian-language normalization is a
 * separate step (roadmap item 6); this module is where it will plug in, through `fold`.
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

/** Lower-cases, collapses white space to one space and drops soft hyphens, remembering where things were. */
export function fold(source: string): Folded {
  const folded: Folded = { text: "", starts: [], ends: [] };
  let index = 0;
  let inSpace = false;
  for (const character of source) {
    const start = index;
    index += character.length;
    if (character === SOFT_HYPHEN) {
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
    // Lower-casing can change the length (the Turkish dotted capital I becomes two characters).
    const lower = character.toLowerCase();
    for (const unit of lower) {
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
