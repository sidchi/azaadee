import { useCallback, useEffect, useRef } from "react";
import { savePosition } from "./library";

/** How long the page number must hold still before it is written down. */
export const SAVE_DELAY_MS = 500;

/**
 * Returns a function to call with the page being read, which saves it to history entry `id`. Writes wait
 * until scrolling pauses, and whatever is waiting is written at once when the document leaves the screen
 * or the window is hidden. Does nothing if `id` is `null` (the document is not in the history).
 */
export function useReadingPosition(id: number | null, initialPage: number) {
  const saved = useRef(initialPage);
  const waiting = useRef<number | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);

  const flush = useCallback(() => {
    clearTimeout(timer.current);
    const page = waiting.current;
    waiting.current = null;
    if (id === null || page === null || page === saved.current) {
      return;
    }
    saved.current = page;
    savePosition(id, page).catch((error: unknown) => {
      console.error("Could not save the reading position", error);
    });
  }, [id]);

  useEffect(() => {
    const onVisibilityChange = () => {
      if (document.visibilityState === "hidden") {
        flush();
      }
    };
    document.addEventListener("visibilitychange", onVisibilityChange);
    window.addEventListener("pagehide", flush);
    return () => {
      document.removeEventListener("visibilitychange", onVisibilityChange);
      window.removeEventListener("pagehide", flush);
      flush();
    };
  }, [flush]);

  return useCallback(
    (page: number) => {
      waiting.current = page;
      clearTimeout(timer.current);
      timer.current = setTimeout(flush, SAVE_DELAY_MS);
    },
    [flush],
  );
}
