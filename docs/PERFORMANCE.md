# Performance budget

Azaadee is meant for modest hardware, including older Android phones, and for documents that are not small:
textbooks, scanned books and court bundles of a thousand pages or more. This page says what the reader promises
for such files, where each limit lives in the code, and which promises are checked by tests and which are not
yet measured.

## The idea

A continuous scroll _looks_ like one tall column holding every page, but the reader never builds that
column. It keeps:

- **one number per page**, its top edge (`src/reader/layout.ts`, a `Float64Array`), so that scroll
  positions can be found by binary search: 8 bytes a page, and a page lookup is about 14 comparisons for
  10,000 pages;
- **a canvas for only the pages near the window**: those on screen, plus a few either side so that
  scrolling meets pages that are already drawn.

Everything else about a page (its text, its images, its decoded fonts) stays in PDF.js's worker, which parses
a page when it is asked for and lets go of it when it is not needed.

## The budget

| What | Limit | Where | Why |
|------|-------|-------|-----|
| Pages drawn beyond the visible ones | 2 each side | `OVERSCAN_PAGES` in `src/reader/budget.ts` | Enough that a steady scroll never shows a blank page; more only costs memory. |
| Canvas pixels kept alive around the window | 32 Mpx (128 MB at 4 bytes a pixel) | `WINDOW_PIXEL_BUDGET` | Overscan stops growing when it would pass this. Pages that are on screen are always drawn, whatever they cost. |
| One page's canvas | 16.7 Mpx (4096 × 4096) | `MAX_CANVAS_PIXELS` in `src/pdf/limits.ts` | A huge page is drawn less sharply rather than allocated in full. |
| Zoom | 25 % to 400 % of actual size | `MIN_ZOOM`, `MAX_ZOOM` in `src/reader/zoom.ts` | Bounds both the pixels a page can need and the area the scroll covers. |
| Text layers | Only for the pages that have a canvas | `TextLayer` in `src/reader/PageView.tsx` | Selectable text costs DOM nodes per page; it is built and torn down with the canvas, so a long document costs the same as a short one. |
| Search matches | 5,000 | `MAX_MATCHES` in `src/search/useSearch.ts` | Bounds the highlights and the list kept in memory; the count shows `+` when the limit is reached. |
| Search progress | Pages are read one at a time; the match list is refreshed every 8 pages after the first match | `useSearch` | The first match appears at once and the interface is never blocked. Page text is dropped after matching, so searching a long file does not grow memory. |
| Outline | 20,000 entries, 12 levels | `src/pdf/pdfDocument.ts` | A hostile file cannot make the outline unbounded. |
| Thumbnails | 120 px wide, windowed in the same way | `THUMBNAIL_WIDTH` | A strip of 2,000 thumbnails costs a few canvases, not 2,000. |
| File size | 200 MB | `src-tauri/src/document.rs` | Set when opening, before anything is parsed. |

At 2× display scaling a typical page (A4 at actual size) is about 3.6 Mpx, so the window holds roughly eight
such pages. In that case the overscan limit (2 + 2 + the visible ones) is reached first; the pixel budget
matters for large pages, high zoom and dense displays.

## Page sizes are read lazily

Reading every page's size before showing the first would take seconds in a 2,000-page file. Instead the
reader asks PDF.js for the size of a page only when the page comes within the window (`usePageSizes`), and
until then assumes that page is the same size as the first. When a page turns out to be a different size,
the scroll is re-laid out and the reader's place is kept: the reader remembers where they are as a page and a
fraction of that page, not as a pixel offset, and restores that after any layout change (`Anchor` in
`layout.ts`).

The trade-off: the scroll bar's length is an estimate for documents whose pages differ in size, and
jumps a little as sizes arrive. For uniform documents, which are most of them, it is exact from the start.

## Staying responsive while zooming

Changing the zoom changes every page's width. The old picture of each page stays on screen, stretched by CSS,
while the new one is drawn; a draw that is still running when the zoom changes again is cancelled rather
than finished. Ctrl + wheel (and a trackpad pinch) therefore feels continuous even though each step is a new render.

## What is tested, and what is not

Checked on every pull request:

- the window stays bounded in a 100,000-page layout, and respects the pixel budget for pages that hit the
  canvas cap (`src/reader/layout.test.ts`);
- a 20,000-page document draws four canvases and reads four page sizes on opening, and scrolling to the
  middle of a 1,000-page document leaves at most six canvases (`src/Reader.test.tsx`);
- searching a document stops at the match limit and reports progress while pages are still being read, and
  highlights and text layers exist only for pages in the window (`src/Reader.test.tsx`);
- zoom stays within its range, and the reader's place survives zooming and late-arriving page sizes.

Not yet measured, and so not promised:

- how long a whole-document search takes on a 2,000-page file. It is bounded by PDF.js's text extraction,
  roughly a page at a time; the number will be recorded here once there are large synthetic files to time.
- frame rate while scrolling, and time to first page, on real documents and real low-end devices. This needs
  the Android build (roadmap item 8) and a set of large, synthetic test files; it will be added there, with
  numbers in this file.
- memory use of PDF.js's worker for very large or image-heavy files. Item 9 (low-end devices) adds memory
  limits for those.
