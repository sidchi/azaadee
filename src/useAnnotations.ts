import { useCallback, useEffect, useState } from "react";
import {
  createHighlight,
  deleteHighlight,
  listAnnotations,
  setPageBookmark,
  type Annotations,
  type NewHighlight,
} from "./annotations";

const EMPTY: Annotations = { bookmarks: [], highlights: [] };

export interface Marks extends Annotations {
  /** Names the document for export. */
  fingerprint: string;
  /** What last went wrong, until something is next saved successfully. */
  error: "load" | "save" | null;
  toggleBookmark: (page: number) => void;
  addHighlights: (highlights: readonly NewHighlight[]) => void;
  removeHighlight: (id: number) => void;
  /** Reads everything again, after an import. */
  reload: () => void;
}

/**
 * The marks on the open document. A change is shown only once it has been stored, so that nothing on
 * screen is lost on the next launch. The app keys the reader by document, so one instance sees one
 * fingerprint.
 */
export function useAnnotations(fingerprint: string): Marks {
  const [marks, setMarks] = useState<Annotations>(EMPTY);
  const [error, setError] = useState<Marks["error"]>(null);

  const reload = useCallback(() => {
    listAnnotations(fingerprint).then(setMarks, (failure: unknown) => {
      console.error("Could not read bookmarks and highlights", failure);
      setError("load");
    });
  }, [fingerprint]);
  useEffect(reload, [reload]);

  const save = useCallback(async (change: () => Promise<void>) => {
    try {
      await change();
      setError(null);
    } catch (failure) {
      console.error("Could not save bookmarks and highlights", failure);
      setError("save");
    }
  }, []);

  const toggleBookmark = useCallback(
    (page: number) => {
      const bookmarked = !marks.bookmarks.includes(page);
      void save(async () => {
        await setPageBookmark(fingerprint, page, bookmarked);
        setMarks((shown) => {
          const others = shown.bookmarks.filter((other) => other !== page);
          return {
            ...shown,
            bookmarks: bookmarked ? [...others, page].sort((a, b) => a - b) : others,
          };
        });
      });
    },
    [fingerprint, marks.bookmarks, save],
  );

  const addHighlights = useCallback(
    (highlights: readonly NewHighlight[]) => {
      void save(async () => {
        for (const highlight of highlights) {
          const stored = await createHighlight(fingerprint, highlight);
          setMarks((shown) => ({
            ...shown,
            highlights: [
              ...shown.highlights.filter((other) => other.id !== stored.id),
              stored,
            ].sort((a, b) => a.page - b.page || a.id - b.id),
          }));
        }
      });
    },
    [fingerprint, save],
  );

  const removeHighlight = useCallback(
    (id: number) => {
      void save(async () => {
        await deleteHighlight(id);
        setMarks((shown) => ({
          ...shown,
          highlights: shown.highlights.filter((other) => other.id !== id),
        }));
      });
    },
    [save],
  );

  return {
    ...marks,
    fingerprint,
    error,
    toggleBookmark,
    addHighlights,
    removeHighlight,
    reload,
  };
}
