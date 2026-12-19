import { useCallback, useEffect, useMemo, useState } from "react";
import type { PdfDocument } from "../pdf/pdfDocument";
import { findMatches, type Match } from "./find";

/** More matches than anyone will step through; stopping here keeps highlights and memory bounded. */
export const MAX_MATCHES = 5000;
/** How long typing must pause before a search starts. */
export const SEARCH_DELAY_MS = 250;
/** Once matches are showing, the list is refreshed after this many more pages (progress shows every page until then). */
const PUBLISH_EVERY = 8;

export interface SearchState {
  query: string;
  /** Matches found so far, in reading order. */
  matches: readonly Match[];
  /** Index into `matches`, or -1. */
  selected: number;
  searching: boolean;
  /** Pages searched so far. */
  searched: number;
  /** Stopped at `MAX_MATCHES`. */
  truncated: boolean;
  /** Changes whenever the reader should be taken to the selected match. */
  revision: number;
}

export interface Search extends SearchState {
  setQuery: (query: string) => void;
  /** Moves the selection by `delta`, wrapping round. */
  step: (delta: 1 | -1) => void;
  /** Matches grouped by page, for drawing. */
  byPage: ReadonlyMap<number, readonly Match[]>;
}

const NONE: Omit<SearchState, "query"> = {
  matches: [],
  selected: -1,
  searching: false,
  searched: 0,
  truncated: false,
  revision: 0,
};

/**
 * Searches a whole document for the typed text, a page at a time so that the first matches appear at once
 * and a long file never blocks the reader. Typing again, or opening another document, abandons the search
 * in progress. Nothing is indexed or kept: page text is read, matched and dropped.
 */
export function useSearch(document: PdfDocument): Search {
  const [query, setQuery] = useState("");
  const [settled, setSettled] = useState("");
  const [state, setState] = useState<SearchState>({ query: "", ...NONE });

  useEffect(() => {
    const timer = setTimeout(() => {
      setSettled(query.trim());
    }, SEARCH_DELAY_MS);
    return () => {
      clearTimeout(timer);
    };
  }, [query]);

  useEffect(() => {
    if (!settled) {
      return;
    }
    const run = { cancelled: false };
    const publish = (found: Match[], searched: number, searching: boolean, truncated: boolean) => {
      setState((previous) => {
        const first = previous.query !== settled || previous.selected < 0;
        const selectFirst = first && found.length > 0;
        return {
          query: settled,
          // Progress alone must not hand the pages a new array to redraw their highlights from.
          matches:
            previous.query === settled && previous.matches.length === found.length
              ? previous.matches
              : found.slice(),
          selected: selectFirst ? 0 : previous.query === settled ? previous.selected : -1,
          searching,
          searched,
          truncated,
          revision: selectFirst ? previous.revision + 1 : previous.revision,
        };
      });
    };

    void (async () => {
      const found: Match[] = [];
      let shownFirst = false;
      publish(found, 0, true, false);
      for (let page = 1; page <= document.pageCount; page++) {
        try {
          const text = await document.pageText(page);
          if (run.cancelled) {
            return;
          }
          found.push(...findMatches(page, text, settled, MAX_MATCHES - found.length));
        } catch (error) {
          // A damaged page has no text to search; the others are still worth searching.
          console.error(`Could not read the text of page ${String(page)}`, error);
          if (run.cancelled) {
            return;
          }
        }
        if (found.length >= MAX_MATCHES) {
          publish(found, page, false, true);
          return;
        }
        if (page === document.pageCount) {
          publish(found, page, false, false);
        } else if (!shownFirst || page % PUBLISH_EVERY === 0) {
          shownFirst ||= found.length > 0;
          publish(found, page, true, false);
        }
      }
    })();

    return () => {
      run.cancelled = true;
    };
  }, [document, settled]);

  const step = useCallback((delta: 1 | -1) => {
    setState((previous) => {
      const count = previous.matches.length;
      if (count === 0) {
        return previous;
      }
      const selected = (Math.max(previous.selected, 0) + delta + count) % count;
      return { ...previous, selected, revision: previous.revision + 1 };
    });
  }, []);

  // With no query, or one that has not been searched yet, what was found for an older query is not shown.
  const current = query.trim() === "" || state.query !== settled ? { query, ...NONE } : state;
  const byPage = useMemo(() => {
    const grouped = new Map<number, Match[]>();
    for (const match of current.matches) {
      const onPage = grouped.get(match.page);
      if (onPage) {
        onPage.push(match);
      } else {
        grouped.set(match.page, [match]);
      }
    }
    return grouped;
  }, [current.matches]);

  return {
    ...current,
    query,
    searching: current.searching || settled !== query.trim(),
    setQuery,
    step,
    byPage,
  };
}
