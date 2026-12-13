import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";

export interface ScrollArea {
  top: number;
  /** The visible size, which is the element's client size. */
  width: number;
  height: number;
}

const UNMEASURED: ScrollArea = { top: 0, width: 0, height: 0 };

/**
 * Tracks a scroll container's position and visible size. `onScroll` runs synchronously inside the scroll
 * event, before React re-renders, which is what lets the reader note where the reader was looking before
 * the layout changes under it.
 */
export function useScrollArea(onScroll?: (element: HTMLElement) => void) {
  const element = useRef<HTMLDivElement>(null);
  const [area, setArea] = useState(UNMEASURED);
  const callback = useRef(onScroll);
  useEffect(() => {
    callback.current = onScroll;
  });

  const measure = useCallback(() => {
    const node = element.current;
    if (!node) {
      return;
    }
    const next = { top: node.scrollTop, width: node.clientWidth, height: node.clientHeight };
    setArea((previous) =>
      previous.top === next.top && previous.width === next.width && previous.height === next.height
        ? previous
        : next,
    );
  }, []);

  useLayoutEffect(() => {
    const node = element.current;
    if (!node) {
      return;
    }
    measure();
    const scrolled = () => {
      callback.current?.(node);
      measure();
    };
    node.addEventListener("scroll", scrolled, { passive: true });
    // Old web views lack ResizeObserver; the window's own resize event then covers most cases.
    const observer = typeof ResizeObserver === "undefined" ? null : new ResizeObserver(measure);
    observer?.observe(node);
    window.addEventListener("resize", measure);
    return () => {
      node.removeEventListener("scroll", scrolled);
      observer?.disconnect();
      window.removeEventListener("resize", measure);
    };
  }, [measure]);

  /** Scrolls to `top`, unless it is already within a pixel of there (so that no scroll event is sent). */
  const scrollTo = useCallback((top: number) => {
    const node = element.current;
    if (node && Math.abs(node.scrollTop - top) > 0.5) {
      node.scrollTop = top;
    }
  }, []);

  /** Scrolls only if the span from `top` to `top + height` is not fully visible, centring it. */
  const reveal = useCallback((top: number, height: number) => {
    const node = element.current;
    if (node && (top < node.scrollTop || top + height > node.scrollTop + node.clientHeight)) {
      node.scrollTop = Math.max(0, top - (node.clientHeight - height) / 2);
    }
  }, []);

  return { element, area, scrollTo, reveal };
}
