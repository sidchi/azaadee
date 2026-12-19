import { useEffect, useRef } from "react";
import type { Search } from "../search/useSearch";

interface SearchBarProps {
  search: Search;
  pageCount: number;
  onClose: () => void;
}

function describe(search: Search, pageCount: number): string {
  if (search.query.trim() === "") {
    return "";
  }
  const count = search.matches.length;
  if (search.searching && count === 0) {
    return `Searching… ${String(search.searched)} of ${String(pageCount)} pages`;
  }
  if (count === 0) {
    return "No matches";
  }
  const where = `${String(search.selected + 1)} of ${String(count)}${search.truncated ? "+" : ""}`;
  return search.searching ? `${where} · searching…` : where;
}

/** The find bar. Enter and Shift+Enter move between matches; Escape closes it. */
export function SearchBar({ search, pageCount, onClose }: SearchBarProps) {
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
        aria-label="Search in document"
        placeholder="Find in document"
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
      <output aria-label="Search result">{describe(search, pageCount)}</output>
      <button
        type="button"
        aria-label="Previous match"
        disabled={search.matches.length === 0}
        onClick={() => {
          search.step(-1);
        }}
      >
        ↑
      </button>
      <button
        type="button"
        aria-label="Next match"
        disabled={search.matches.length === 0}
        onClick={() => {
          search.step(1);
        }}
      >
        ↓
      </button>
      <button type="button" aria-label="Close search" onClick={onClose}>
        ✕
      </button>
    </form>
  );
}
