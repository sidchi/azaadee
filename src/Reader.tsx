import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import type { Highlight } from "./annotations";
import { useI18n } from "./i18n/I18n";
import type { OutlineEntry, PdfDocument } from "./pdf/pdfDocument";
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
import { MarksPanel } from "./reader/MarksPanel";
import { Outline } from "./reader/Outline";
import { PageView } from "./reader/PageView";
import { SearchBar } from "./reader/SearchBar";
import { highlightsFromSelection } from "./reader/selection";
import { actionFor, type ReaderAction } from "./reader/shortcuts";
import { Thumbnails } from "./reader/Thumbnails";
import { usePageSizes } from "./reader/usePageSizes";
import { useSearch } from "./search/useSearch";
import type { Match } from "./search/find";
import { useScrollArea } from "./reader/useScrollArea";
import type { Marks } from "./useAnnotations";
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
  /** Bookmarks and highlights. Without them the reader offers neither. */
  marks?: Marks;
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
  marks,
  onOpen,
  onClose,
}: ReaderProps) {
  const { pageCount } = document;
  const { t } = useI18n();
  const [mode, setMode] = useState<ZoomMode>({ kind: "auto" });
  const [sidebar, setSidebar] = useState<"thumbnails" | "outline" | "marks" | null>(null);
  const [needsSelection, setNeedsSelection] = useState(false);
  const [searching, setSearching] = useState(false);
  const [outline, setOutline] = useState<readonly OutlineEntry[]>([]);
  const sizes = usePageSizes(document);
  const search = useSearch(document);

  useEffect(() => {
    let current = true;
    document.outline().then(
      (entries) => {
        if (current) {
          setOutline(entries);
        }
      },
      (error: unknown) => {
        console.error("Could not read the outline", error);
      },
    );
    return () => {
      current = false;
    };
  }, [document]);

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

  // Take the reader to the selected match, but only when asked (a step or the first result), not whenever
  // the layout moves. The scroll is left alone if the match is already in view.
  const revealSelected = useRef<() => void>(undefined);
  useEffect(() => {
    revealSelected.current = () => {
      const match = search.matches[search.selected];
      const rect = match?.rects[0];
      if (!match || !rect) {
        return;
      }
      const box = layout.boxes[match.page - 1];
      if (!box) {
        return;
      }
      const scale = box.width / sizes.sizeOf(match.page).width;
      const y = topOf(layout, match.page) + rect.y * scale;
      const height = rect.height * scale;
      if (y < area.top || y + height > area.top + area.height) {
        scrollTo(Math.max(0, y - area.height / 3));
      }
    };
  });
  useEffect(() => {
    if (search.revision > 0) {
      revealSelected.current?.();
    }
  }, [search.revision]);

  const currentFactor = useCallback((): number => {
    const box = layout.boxes[page - 1];
    return box ? factorOf(box.width, sizes.sizeOf(page)) : 1;
  }, [layout, page, sizes]);

  const zoomTo = useCallback((factor: number) => {
    setMode({ kind: "custom", factor: clampFactor(factor) });
  }, []);

  const highlightSelection = useCallback(() => {
    const container = scroller.current;
    if (!marks || !container) {
      return;
    }
    const selection = window.getSelection();
    const found = highlightsFromSelection(selection, container, (number) => {
      const box = layout.boxes[number - 1];
      return box ? box.width / sizes.sizeOf(number).width : undefined;
    });
    setNeedsSelection(found.length === 0);
    if (found.length > 0) {
      marks.addHighlights(found);
      // The selection would otherwise sit on top of the new highlight and hide it.
      selection?.removeAllRanges();
    }
  }, [layout, marks, scroller, sizes]);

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
          setSidebar((shown) => (shown === "thumbnails" ? null : "thumbnails"));
          break;
        case "outline":
          if (outline.length > 0) {
            setSidebar((shown) => (shown === "outline" ? null : "outline"));
          }
          break;
        case "bookmark":
          marks?.toggleBookmark(page);
          break;
        case "highlight":
          highlightSelection();
          break;
        case "marks":
          if (marks) {
            setSidebar((shown) => (shown === "marks" ? null : "marks"));
          }
          break;
        case "search":
          setSearching(true);
          break;
        case "escape":
          setSearching(false);
          search.setQuery("");
          setNeedsSelection(false);
          break;
      }
    },
    [
      currentFactor,
      goTo,
      highlightSelection,
      marks,
      outline.length,
      page,
      pageCount,
      search,
      zoomTo,
    ],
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

  const highlightsByPage = useMemo(() => {
    const grouped = new Map<number, Highlight[]>();
    for (const highlight of marks?.highlights ?? []) {
      grouped.set(highlight.page, [...(grouped.get(highlight.page) ?? []), highlight]);
    }
    return grouped;
  }, [marks?.highlights]);

  const contentWidth = Math.max(area.width, layout.maxWidth + 2 * PAGE_PADDING);
  const selectedMatch: Match | undefined = search.matches[search.selected];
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
          matches={search.byPage.get(number)}
          selected={selectedMatch}
          highlights={highlightsByPage.get(number)}
          scale={box.width / sizes.sizeOf(number).width}
        />,
      );
    }
  }

  return (
    <main className="reader">
      <header>
        <button type="button" onClick={onClose}>
          {t.close}
        </button>
        <button type="button" onClick={onOpen}>
          {t.open}
        </button>
        <h1 title={name}>{name}</h1>
        <button
          type="button"
          aria-pressed={sidebar === "thumbnails"}
          onClick={() => {
            perform({ type: "thumbnails" });
          }}
        >
          {t.thumbnails}
        </button>
        {outline.length > 0 && (
          <button
            type="button"
            aria-pressed={sidebar === "outline"}
            onClick={() => {
              perform({ type: "outline" });
            }}
          >
            {t.outline}
          </button>
        )}
        <button
          type="button"
          aria-pressed={searching}
          onClick={() => {
            if (searching) {
              perform({ type: "escape" });
            } else {
              perform({ type: "search" });
            }
          }}
        >
          {t.search}
        </button>
        {marks && (
          <>
            <button
              type="button"
              aria-pressed={marks.bookmarks.includes(page)}
              onClick={() => {
                perform({ type: "bookmark" });
              }}
            >
              {t.bookmark}
            </button>
            <button
              type="button"
              // Pressing a button would otherwise clear the selection it is about to use.
              onMouseDown={(event) => {
                event.preventDefault();
              }}
              onClick={() => {
                perform({ type: "highlight" });
              }}
            >
              {t.highlight}
            </button>
            <button
              type="button"
              aria-pressed={sidebar === "marks"}
              onClick={() => {
                perform({ type: "marks" });
              }}
            >
              {t.marks}
            </button>
          </>
        )}
        <div className="zoom" role="group" aria-label={t.zoomGroup}>
          <button
            type="button"
            aria-label={t.zoomOut}
            onClick={() => {
              perform({ type: "zoom", direction: -1 });
            }}
          >
            −
          </button>
          <select
            aria-label={t.zoomMode}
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
            <option value="auto">{t.zoomAuto}</option>
            <option value="fit-width">{t.zoomFitWidth}</option>
            <option value="fit-page">{t.zoomFitPage}</option>
            <option value="actual">{t.zoomActual}</option>
            {mode.kind === "custom" && <option value="custom">{describeZoom(mode.factor)}</option>}
          </select>
          <button
            type="button"
            aria-label={t.zoomIn}
            onClick={() => {
              perform({ type: "zoom", direction: 1 });
            }}
          >
            +
          </button>
          <output aria-label={t.currentZoom}>{describeZoom(currentFactor())}</output>
        </div>
        <nav aria-label={t.pagesNav}>
          <button
            type="button"
            aria-label={t.previousPage}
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
            aria-label={t.nextPage}
            disabled={page === pageCount}
            onClick={() => {
              goTo(page + 1);
            }}
          >
            ›
          </button>
        </nav>
      </header>
      {searching && (
        <SearchBar
          search={search}
          pageCount={pageCount}
          onClose={() => {
            perform({ type: "escape" });
            scroller.current?.focus({ preventScroll: true });
          }}
        />
      )}
      {needsSelection && (
        <p className="reader-notice" role="status">
          {t.selectTextFirst}
        </p>
      )}
      {marks?.error && (
        <p className="reader-notice error" role="alert">
          {marks.error === "load" ? t.marksLoadFailed : t.marksSaveFailed}
        </p>
      )}
      <div className="reader-body">
        {sidebar === "thumbnails" && (
          <Thumbnails document={document} sizes={sizes} current={page} onSelect={goTo} />
        )}
        {sidebar === "outline" && <Outline entries={outline} onSelect={goTo} />}
        {sidebar === "marks" && marks && <MarksPanel marks={marks} onSelect={goTo} />}
        <div
          className="pages"
          ref={scroller}
          tabIndex={0}
          role="region"
          aria-label={t.documentPages}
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
  const { t } = useI18n();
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
        aria-label={t.pageNumber}
        inputMode="numeric"
        value={draft}
        onChange={(event) => {
          setDraft(event.target.value);
        }}
        onBlur={commit}
      />
      <span>{t.ofPageCount(props.pageCount)}</span>
    </form>
  );
}
