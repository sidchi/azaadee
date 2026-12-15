/**
 * The limits that keep a long document readable on modest hardware. `docs/PERFORMANCE.md` explains where
 * each number comes from; the tests in `layout.test.ts` and `Reader.test.tsx` hold the code to them.
 */

/** Pages drawn beyond the visible ones, on each side, so that scrolling meets pages already drawn. */
export const OVERSCAN_PAGES = 2;

/**
 * The most pixels of page canvas kept alive beyond what is on screen, at 4 bytes a pixel: 32 Mpx is
 * 128 MB. Pages that are visible are always drawn, whatever they cost.
 */
export const WINDOW_PIXEL_BUDGET = 32 * 1024 * 1024;

/** Thumbnails are drawn this wide, in CSS pixels. */
export const THUMBNAIL_WIDTH = 120;
