/**
 * The only module that talks to PDF.js.
 *
 * The "legacy" build is used on purpose: the app renders in whatever web view the system provides, which
 * can be well behind the newest browsers, and this build carries its own polyfills.
 */
import { getDocument, GlobalWorkerOptions, TextLayer } from "pdfjs-dist/legacy/build/pdf.mjs";
import workerUrl from "pdfjs-dist/legacy/build/pdf.worker.min.mjs?url";
import { MAX_CANVAS_PIXELS } from "./limits";
import { PdfError } from "./pdfError";
import { runBox, toMatrix } from "./textGeometry";
import type { OutlineEntry, PageText, TextRun } from "./textTypes";

export type { OutlineEntry, PageText, Rect, TextRun } from "./textTypes";

GlobalWorkerOptions.workerSrc = workerUrl;

export { MAX_CANVAS_PIXELS };

function toPdfError(error: unknown): PdfError {
  const name = error instanceof Error ? error.name : "";
  if (name === "PasswordException") {
    return new PdfError("password", error);
  }
  // A damaged page tree surfaces as FormatError or UnknownErrorException rather than InvalidPDFException.
  const corrupt = ["InvalidPDFException", "FormatError", "UnknownErrorException"];
  return new PdfError(corrupt.includes(name) ? "corrupt" : "unknown", error);
}

export interface Render {
  /** Settles when drawing finishes; also resolves if the render was cancelled. */
  done: Promise<void>;
  cancel: () => void;
}

/** A page's size in PDF units (1/72 inch), after rotation. */
export interface PageSize {
  width: number;
  height: number;
}

export interface PdfDocument {
  pageCount: number;
  /** The size of a page (numbered from 1). Pages differ in size, so this is asked for as pages are needed. */
  pageSize: (page: number) => Promise<PageSize>;
  /**
   * Draws a page (numbered from 1) `cssWidth` CSS pixels wide, replacing what was there. The canvas is
   * given the drawn bitmap only; the caller sizes it with CSS.
   */
  renderPage: (page: number, canvas: HTMLCanvasElement, cssWidth: number) => Render;
  /** The text of a page (numbered from 1), with where each piece sits. Used by search. */
  pageText: (page: number) => Promise<PageText>;
  /**
   * Fills `container` with invisible, selectable text laid over a page drawn `cssWidth` CSS pixels wide,
   * replacing what was there. The container's own size and position are the caller's to set.
   */
  renderTextLayer: (page: number, container: HTMLElement, cssWidth: number) => Render;
  /** The table of contents, empty if the document has none. Links that leave the document are not followed. */
  outline: () => Promise<OutlineEntry[]>;
  close: () => Promise<void>;
}

/** Deepest and largest outline the reader will build, so that a hostile file cannot make it unbounded. */
const MAX_OUTLINE_DEPTH = 12;
const MAX_OUTLINE_ENTRIES = 20_000;

/** How large to draw a page that is `width` × `height` PDF units, to be `cssWidth` CSS pixels wide. */
export function pageScale(
  width: number,
  height: number,
  cssWidth: number,
  pixelRatio: number,
): { css: number; pixelRatio: number } {
  const css = cssWidth / width;
  const pixels = width * height * css * css * pixelRatio * pixelRatio;
  return {
    css,
    pixelRatio:
      pixels > MAX_CANVAS_PIXELS ? pixelRatio * Math.sqrt(MAX_CANVAS_PIXELS / pixels) : pixelRatio,
  };
}

function bundled(folder: string): string {
  return new URL(`pdfjs/${folder}/`, globalThis.document.baseURI).href;
}

/** Parses a PDF. Takes ownership of `data`, which is handed to the worker. */
export async function openPdf(data: ArrayBuffer): Promise<PdfDocument> {
  const task = getDocument({
    data,
    cMapUrl: bundled("cmaps"),
    standardFontDataUrl: bundled("standard_fonts"),
    wasmUrl: bundled("wasm"),
    useWasm: false,
  });
  let pdf: Awaited<typeof task.promise>;
  try {
    pdf = await task.promise;
    // A file can have a readable trailer and still have no usable pages.
    await pdf.getPage(1);
  } catch (error) {
    await task.destroy();
    throw toPdfError(error);
  }

  return {
    pageCount: pdf.numPages,
    close: () => task.destroy(),
    async pageSize(number) {
      const size = (
        await pdf.getPage(number).catch((error: unknown) => {
          throw toPdfError(error);
        })
      ).getViewport({ scale: 1 });
      return { width: size.width, height: size.height };
    },
    async pageText(number) {
      const page = await pdf.getPage(number).catch((error: unknown) => {
        throw toPdfError(error);
      });
      try {
        const viewport = toMatrix(page.getViewport({ scale: 1 }).transform);
        const runs: TextRun[] = [];
        for (const item of (await page.getTextContent()).items) {
          if (!("str" in item)) {
            continue; // marked-content markers carry no text
          }
          if (item.str === "") {
            const last = runs.at(-1);
            if (item.hasEOL && last) {
              last.endsLine = true;
            }
            continue;
          }
          const box = runBox(
            viewport,
            toMatrix(item.transform as number[]),
            item.width,
            item.height,
          );
          runs.push({ text: item.str, ...box, endsLine: item.hasEOL });
        }
        return { runs };
      } catch (error) {
        throw toPdfError(error);
      } finally {
        // Searching walks every page; let PDF.js drop what it parsed for this one.
        page.cleanup();
      }
    },
    renderTextLayer(number, container, cssWidth) {
      let cancelled = false;
      let layer: TextLayer | undefined;

      const draw = async () => {
        const page = await pdf.getPage(number);
        if (cancelled) {
          return;
        }
        const scale = cssWidth / page.getViewport({ scale: 1 }).width;
        container.replaceChildren();
        container.style.setProperty("--total-scale-factor", String(scale));
        layer = new TextLayer({
          textContentSource: page.streamTextContent(),
          container,
          viewport: page.getViewport({ scale }),
        });
        await layer.render();
      };

      return {
        done: draw().catch((error: unknown) => {
          if (!cancelled) {
            throw toPdfError(error);
          }
        }),
        cancel() {
          cancelled = true;
          layer?.cancel();
        },
      };
    },
    async outline() {
      const root = await pdf.getOutline().catch(() => null);
      if (!root) {
        return [];
      }
      let budget = MAX_OUTLINE_ENTRIES;
      const pageOf = async (destination: unknown): Promise<number | null> => {
        const resolved =
          typeof destination === "string" ? await pdf.getDestination(destination) : destination;
        const target: unknown = Array.isArray(resolved) ? (resolved as unknown[])[0] : null;
        if (typeof target === "number") {
          return target + 1 <= pdf.numPages ? target + 1 : null;
        }
        if (target && typeof target === "object") {
          return (await pdf.getPageIndex(target as Parameters<typeof pdf.getPageIndex>[0])) + 1;
        }
        return null;
      };
      const convert = async (items: typeof root, depth: number): Promise<OutlineEntry[]> => {
        const entries: OutlineEntry[] = [];
        for (const item of items) {
          if (budget-- <= 0) {
            break;
          }
          const page = item.dest ? await pageOf(item.dest).catch(() => null) : null;
          const children =
            depth < MAX_OUTLINE_DEPTH ? await convert(item.items as typeof root, depth + 1) : [];
          entries.push({ title: item.title.trim() || "Untitled", page, children });
        }
        return entries;
      };
      return convert(root, 1);
    },
    renderPage(number, canvas, cssWidth) {
      let cancelled = false;
      let cancelDrawing: (() => void) | undefined;

      const draw = async () => {
        const page = await pdf.getPage(number);
        if (cancelled) {
          return;
        }
        const size = page.getViewport({ scale: 1 });
        const scale = pageScale(
          size.width,
          size.height,
          cssWidth,
          globalThis.devicePixelRatio || 1,
        );
        const viewport = page.getViewport({ scale: scale.css * scale.pixelRatio });
        // PDF.js refuses to share a canvas between renders, so each one draws on its own and is copied.
        const buffer = canvas.ownerDocument.createElement("canvas");
        buffer.width = Math.floor(viewport.width);
        buffer.height = Math.floor(viewport.height);
        const render = page.render({ canvas: buffer, viewport });
        cancelDrawing = () => {
          render.cancel();
        };
        await render.promise;
        canvas.width = buffer.width;
        canvas.height = buffer.height;
        canvas.getContext("2d")?.drawImage(buffer, 0, 0);
      };

      return {
        done: draw().catch((error: unknown) => {
          if (!cancelled) {
            throw toPdfError(error);
          }
        }),
        cancel() {
          cancelled = true;
          cancelDrawing?.();
        },
      };
    },
  };
}
