import { useEffect, useLayoutEffect, useMemo, useRef } from "react";
import { useI18n } from "../i18n/I18n";
import type { PdfDocument } from "../pdf/pdfDocument";
import { OVERSCAN_PAGES, THUMBNAIL_WIDTH, WINDOW_PIXEL_BUDGET } from "./budget";
import { buildLayout, renderWindow, topOf, type Layout } from "./layout";
import { PageCanvas } from "./PageCanvas";
import type { PageSizes } from "./usePageSizes";
import { useScrollArea } from "./useScrollArea";

const GAP = 8;
const PADDING = 8;
/** Room under each thumbnail for its page number. */
const LABEL = 24;

interface ThumbnailsProps {
  document: PdfDocument;
  sizes: PageSizes;
  current: number;
  onSelect: (page: number) => void;
}

/** A strip of small pages, laid out and windowed the same way as the main scroll. */
export function Thumbnails({ document, sizes, current, onSelect }: ThumbnailsProps) {
  const { pageCount } = document;
  const { t } = useI18n();
  const { element: strip, area, reveal } = useScrollArea();
  const layoutRef = useRef<Layout | null>(null);

  const layout = useMemo(
    () =>
      buildLayout(
        Array.from({ length: pageCount }, (_, index) => {
          const size = sizes.sizeOf(index + 1);
          return {
            width: THUMBNAIL_WIDTH,
            height: (THUMBNAIL_WIDTH * size.height) / size.width + LABEL,
          };
        }),
        GAP,
        PADDING,
      ),
    [pageCount, sizes],
  );
  useLayoutEffect(() => {
    layoutRef.current = layout;
  }, [layout]);

  const pixelRatio = globalThis.devicePixelRatio || 1;
  const range = renderWindow(layout, area.top, area.height, {
    overscan: OVERSCAN_PAGES,
    pixelBudget: WINDOW_PIXEL_BUDGET,
    pixelRatio,
  });
  const { request } = sizes;
  useEffect(() => {
    request(range.first, range.last);
  }, [request, range.first, range.last]);

  // Keep the current page's thumbnail in view as the reader moves through the document, but only then:
  // otherwise the strip would fight someone scrolling it by hand.
  useEffect(() => {
    const laidOut = layoutRef.current;
    const box = laidOut?.boxes[current - 1];
    if (laidOut && box) {
      reveal(topOf(laidOut, current), box.height);
    }
  }, [current, reveal]);

  const items = [];
  for (let page = range.first; page <= range.last; page++) {
    const box = layout.boxes[page - 1];
    if (!box) {
      continue;
    }
    items.push(
      <button
        key={page}
        type="button"
        className="thumbnail"
        aria-label={t.goToPage(page)}
        aria-current={page === current ? "page" : undefined}
        style={{ top: topOf(layout, page), height: box.height }}
        onClick={() => {
          onSelect(page);
        }}
      >
        <PageCanvas
          document={document}
          page={page}
          pageCount={pageCount}
          width={THUMBNAIL_WIDTH}
          ready={sizes.isKnown(page)}
        />
        <span aria-hidden="true">{page}</span>
      </button>,
    );
  }

  return (
    <div className="thumbnails" role="region" aria-label={t.thumbnails} ref={strip}>
      <div className="thumbnails-inner" style={{ height: layout.height }}>
        {items}
      </div>
    </div>
  );
}
