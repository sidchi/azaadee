import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import type { PdfDocument } from "./pdf/pdfDocument";
import { OVERSCAN_PAGES, WINDOW_PIXEL_BUDGET } from "./reader/budget";
import {
  anchorAt,
  buildLayout,
  clampPage,
  currentPage,
  renderWindow,
  scrollTopFor,
  topOf,
  type Anchor,
  type Layout,
} from "./reader/layout";
import { PageView } from "./reader/PageView";
import { actionFor, type ReaderAction } from "./reader/shortcuts";
import { Thumbnails } from "./reader/Thumbnails";
import { usePageSizes } from "./reader/usePageSizes";
import { useScrollArea } from "./reader/useScrollArea";
import {
  clampFactor,
  describeZoom,
  factorOf,
  pageCssWidth,
  stepZoom,
  type ZoomMode,
} from "./reader/zoom";

/** Space between pages, and between the pages and the edge of the window, in CSS pixels. */
const PAGE_GAP = 12;
const PAGE_PADDING = 16;
/** How strongly Ctrl + wheel (and a trackpad pinch, which arrives as one) changes the zoom. */
const WHEEL_ZOOM_RATE = 0.005;
const MAX_WHEEL_DELTA = 50;

interface ReaderProps {
  name: string;
  document: PdfDocument;
  /** The page to start on. */
  initialPage?: number;
  /** Told which page is being read, after each scroll. */
  onPageChange?: (page: number) => void;
  onOpen: () => void;
  onClose: () => void;
}

/**
 * Shows the whole document as one scroll. Only the pages near the window are drawn (see `layout.ts` and
 * `budget.ts`). Give it a `key` per document so that it starts again at that document's `initialPage`.
 */
export function Reader({
  name,
  document,
  initialPage = 1,
  onPageChange,
  onOpen,
  onClose,
}: ReaderProps) {
  const { pageCount } = document;
  const [mode, setMode] = useState<ZoomMode>({ kind: "auto" });
  const [showThumbnails, setShowThumbnails] = useState(false);
  const sizes = usePageSizes(document);

  // Where the reader is looking, in terms that survive the pages changing size (zoom, window resize, a
  // page turning out larger than assumed). Updated by scroll events only.
  const anchor = useRef<Anchor>({ page: initialPage, fraction: 0 });
  const layoutRef = useRef<Layout | null>(null);
  const onScroll = useCallback(
    (node: HTMLElement) => {
      if (layoutRef.current) {
        anchor.current = anchorAt(layoutRef.current, node.scrollTop);
        onPageChange?.(currentPage(layoutRef.current, node.scrollTop, node.clientHeight));
      }
    },
    [onPageChange],
  );
  const { element: scroller, area, scrollTo } = useScrollArea(onScroll);

  const layout = useMemo(() => {
    const boxes = Array.from({ length: pageCount }, (_, index) => {
      const size = sizes.sizeOf(index + 1);
      const width = pageCssWidth(mode, size, area, PAGE_PADDING);
      return { width, height: (width * size.height) / size.width };
    });
    const lastHeight = boxes.at(-1)?.height ?? 0;
    const endSpace = Math.max(0, area.height - lastHeight - 2 * PAGE_PADDING);
    return buildLayout(boxes, PAGE_GAP, PAGE_PADDING, endSpace);
    // `area` changes with every scroll, but only its size affects the layout.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pageCount, sizes, mode, area.width, area.height]);

  // Keep the reader's place when the layout shifts under them.
  useLayoutEffect(() => {
    layoutRef.current = layout;
    scrollTo(scrollTopFor(layout, anchor.current));
  }, [layout, scrollTo]);

  const page = currentPage(layout, area.top, area.height);
  const range = renderWindow(layout, area.top, area.height, {
    overscan: OVERSCAN_PAGES,
    pixelBudget: WINDOW_PIXEL_BUDGET,
    pixelRatio: globalThis.devicePixelRatio || 1,
  });
  const { request } = sizes;
  useEffect(() => {
    request(range.first, range.last);
  }, [request, range.first, range.last]);

  const goTo = useCallback(
    (target: number) => {
      const wanted = clampPage(layout, target);
      // The first page stops at the top edge, so that its margin is not scrolled away.
      scrollTo(wanted === 1 ? 0 : topOf(layout, wanted));
    },
    [layout, scrollTo],
  );

  const currentFactor = useCallback((): number => {
    const box = layout.boxes[page - 1];
    return box ? factorOf(box.width, sizes.sizeOf(page)) : 1;
  }, [layout, page, sizes]);

  const zoomTo = useCallback((factor: number) => {
    setMode({ kind: "custom", factor: clampFactor(factor) });
  }, []);

  const perform = useCallback(
    (action: ReaderAction) => {
      switch (action.type) {
        case "page":
          goTo(page + action.delta);
          break;
        case "first":
          goTo(1);
          break;
        case "last":
          goTo(pageCount);
          break;
        case "zoom":
          zoomTo(stepZoom(currentFactor(), action.direction));
          break;
        case "mode":
          setMode({ kind: action.mode });
          break;
        case "thumbnails":
          setShowThumbnails((shown) => !shown);
          break;
      }
    },
    [currentFactor, goTo, page, pageCount, zoomTo],
  );

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      const action = actionFor(event);
      if (action) {
        event.preventDefault();
        perform(action);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => {
      window.removeEventListener("keydown", onKey);
    };
  }, [perform]);

  // Ctrl + wheel zooms. Browsers send a trackpad pinch the same way. This needs a listener that is not
  // passive, which React's `onWheel` is not, so it is attached by hand.
  useEffect(() => {
    const node = scroller.current;
    if (!node) {
      return;
    }
    const onWheel = (event: WheelEvent) => {
      if (!event.ctrlKey && !event.metaKey) {
        return;
      }
      event.preventDefault();
      const delta = Math.min(Math.max(event.deltaY, -MAX_WHEEL_DELTA), MAX_WHEEL_DELTA);
      zoomTo(currentFactor() * Math.exp(-delta * WHEEL_ZOOM_RATE));
    };
    node.addEventListener("wheel", onWheel, { passive: false });
    return () => {
      node.removeEventListener("wheel", onWheel);
    };
  }, [currentFactor, scroller, zoomTo]);

  // So that the arrow keys and the space bar scroll the pages as soon as a document opens.
  useEffect(() => {
    scroller.current?.focus({ preventScroll: true });
  }, [scroller]);

  const contentWidth = Math.max(area.width, layout.maxWidth + 2 * PAGE_PADDING);
  const pages = [];
  for (let number = range.first; number <= range.last; number++) {
    const box = layout.boxes[number - 1];
    if (box) {
      pages.push(
        <PageView
          key={number}
          document={document}
          page={number}
          pageCount={pageCount}
          top={topOf(layout, number)}
          left={(contentWidth - box.width) / 2}
          width={box.width}
          height={box.height}
          ready={sizes.isKnown(number)}
        />,
      );
    }
  }

  return (
    <main className="reader">
      <header>
        <button type="button" onClick={onClose}>
          Close
        </button>
        <button type="button" onClick={onOpen}>
          Open…
        </button>
        <h1 title={name}>{name}</h1>
        <button
          type="button"
          aria-pressed={showThumbnails}
          onClick={() => {
            perform({ type: "thumbnails" });
          }}
        >
          Thumbnails
        </button>
        <div className="zoom" role="group" aria-label="Zoom">
          <button
            type="button"
            aria-label="Zoom out"
            onClick={() => {
              perform({ type: "zoom", direction: -1 });
            }}
          >
            −
          </button>
          <select
            aria-label="Zoom mode"
            value={mode.kind}
            onChange={(event) => {
              const kind = event.target.value;
              if (
                kind === "auto" ||
                kind === "fit-width" ||
                kind === "fit-page" ||
                kind === "actual"
              ) {
                setMode({ kind });
              }
            }}
          >
            <option value="auto">Automatic</option>
            <option value="fit-width">Fit width</option>
            <option value="fit-page">Fit page</option>
            <option value="actual">Actual size</option>
            {mode.kind === "custom" && <option value="custom">{describeZoom(mode.factor)}</option>}
          </select>
          <button
            type="button"
            aria-label="Zoom in"
            onClick={() => {
              perform({ type: "zoom", direction: 1 });
            }}
          >
            +
          </button>
          <output aria-label="Current zoom">{describeZoom(currentFactor())}</output>
        </div>
        <nav aria-label="Pages">
          <button
            type="button"
            aria-label="Previous page"
            disabled={page === 1}
            onClick={() => {
              goTo(page - 1);
            }}
          >
            ‹
          </button>
          <PageNumber key={page} page={page} pageCount={pageCount} onChange={goTo} />
          <button
            type="button"
            aria-label="Next page"
            disabled={page === pageCount}
            onClick={() => {
              goTo(page + 1);
            }}
          >
            ›
          </button>
        </nav>
      </header>
      <div className="reader-body">
        {showThumbnails && (
          <Thumbnails document={document} sizes={sizes} current={page} onSelect={goTo} />
        )}
        <div
          className="pages"
          ref={scroller}
          tabIndex={0}
          role="region"
          aria-label="Document pages"
        >
          <div className="pages-inner" style={{ width: contentWidth, height: layout.height }}>
            {pages}
          </div>
        </div>
      </div>
    </main>
  );
}

/** The editable page number. A typed value takes effect on Enter or when the field loses focus. */
function PageNumber(props: { page: number; pageCount: number; onChange: (page: number) => void }) {
  const [draft, setDraft] = useState(String(props.page));
  const commit = () => {
    const typed = Number(draft);
    if (draft.trim() !== "" && Number.isFinite(typed)) {
      props.onChange(typed);
    }
    setDraft(String(props.page));
  };

  return (
    <form
      onSubmit={(event) => {
        event.preventDefault();
        commit();
      }}
    >
      <input
        aria-label="Page number"
        inputMode="numeric"
        value={draft}
        onChange={(event) => {
          setDraft(event.target.value);
        }}
        onBlur={commit}
      />
      <span> of {props.pageCount}</span>
    </form>
  );
}
