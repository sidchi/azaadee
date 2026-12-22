import { useEffect, useRef } from "react";
import type { Catalog } from "../i18n/en";
import { useI18n } from "../i18n/I18n";
import type { Search } from "../search/useSearch";

interface SearchBarProps {
  search: Search;
  pageCount: number;
  onClose: () => void;
}

function describe(t: Catalog, search: Search, pageCount: number): string {
  if (search.query.trim() === "") {
    return "";
  }
  const count = search.matches.length;
  if (search.searching && count === 0) {
    return t.searchingProgress(search.searched, pageCount);
  }
  if (count === 0) {
    return t.noMatches;
  }
  const where = t.matchPosition(search.selected + 1, count, search.truncated);
  return search.searching ? t.stillSearching(where) : where;
}

/** The find bar. Enter and Shift+Enter move between matches; Escape closes it. */
export function SearchBar({ search, pageCount, onClose }: SearchBarProps) {
  const { t } = useI18n();
  const input = useRef<HTMLInputElement>(null);
  useEffect(() => {
    input.current?.focus();
    input.current?.select();
  }, []);

  return (
    <form
      className="search-bar"
      role="search"
      onSubmit={(event) => {
        event.preventDefault();
      }}
    >
      <input
        ref={input}
        type="search"
        aria-label={t.searchInDocument}
        placeholder={t.findPlaceholder}
        value={search.query}
        onChange={(event) => {
          search.setQuery(event.target.value);
        }}
        onKeyDown={(event) => {
          if (event.key === "Enter") {
            event.preventDefault();
            search.step(event.shiftKey ? -1 : 1);
          } else if (event.key === "Escape") {
            event.preventDefault();
            onClose();
          }
        }}
      />
      <output aria-label={t.searchResult}>{describe(t, search, pageCount)}</output>
      <button
        type="button"
        aria-label={t.previousMatch}
        disabled={search.matches.length === 0}
        onClick={() => {
          search.step(-1);
        }}
      >
        ↑
      </button>
      <button
        type="button"
        aria-label={t.nextMatch}
        disabled={search.matches.length === 0}
        onClick={() => {
          search.step(1);
        }}
      >
        ↓
      </button>
      <button type="button" aria-label={t.closeSearch} onClick={onClose}>
        ✕
      </button>
    </form>
  );
}
