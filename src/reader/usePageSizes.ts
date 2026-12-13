import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { PageSize, PdfDocument } from "../pdf/pdfDocument";

/** Used until a page's real size is known: A4 portrait in PDF units. */
const A4: PageSize = { width: 595, height: 842 };

export interface PageSizes {
  /** A page's size, or a stand-in (the first page's, else A4) until it has been read. */
  sizeOf: (page: number) => PageSize;
  /** Whether `sizeOf` is the page's real size. */
  isKnown: (page: number) => boolean;
  /** Starts reading the sizes of pages `first` to `last`, skipping those already asked for. */
  request: (first: number, last: number) => void;
}

/**
 * Page sizes, read as pages come near the screen rather than all up front: reading every page of a
 * 2,000-page file before showing the first would take seconds. Until then the first page's size stands in
 * for the others, and the scroll position is held steady as real sizes arrive (see `Reader`).
 */
export function usePageSizes(document: PdfDocument): PageSizes {
  const [sizes, setSizes] = useState<ReadonlyMap<number, PageSize>>(new Map());
  const asked = useRef(new Set<number>());

  // A new document starts from nothing.
  useEffect(() => {
    const requested = asked.current;
    return () => {
      requested.clear();
    };
  }, [document]);

  const request = useCallback(
    (first: number, last: number) => {
      for (let page = first; page <= last; page++) {
        if (asked.current.has(page)) {
          continue;
        }
        asked.current.add(page);
        document.pageSize(page).then(
          (size) => {
            setSizes((known) => new Map(known).set(page, size));
          },
          (error: unknown) => {
            // The page is drawn with the stand-in size, and its own render reports the damage.
            console.error(`Could not read the size of page ${String(page)}`, error);
            setSizes((known) => new Map(known).set(page, known.get(1) ?? A4));
          },
        );
      }
    },
    [document],
  );

  return useMemo(
    () => ({
      sizeOf: (page) => sizes.get(page) ?? sizes.get(1) ?? A4,
      isKnown: (page) => sizes.has(page),
      request,
    }),
    [sizes, request],
  );
}
