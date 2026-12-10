/**
 * The only module that talks to PDF.js.
 *
 * The "legacy" build is used on purpose: the app renders in whatever web view the system provides, which
 * can be well behind the newest browsers, and this build carries its own polyfills.
 */
import { getDocument, GlobalWorkerOptions } from "pdfjs-dist/legacy/build/pdf.mjs";
import workerUrl from "pdfjs-dist/legacy/build/pdf.worker.min.mjs?url";
import { PdfError } from "./pdfError";

GlobalWorkerOptions.workerSrc = workerUrl;

/** Upper bound on a page's backing canvas (4096 × 4096), so that huge pages cannot exhaust memory. */
export const MAX_CANVAS_PIXELS = 4096 * 4096;
/** PDF units are 1/72 inch and CSS pixels 1/96 inch: this is "actual size". */
const CSS_PIXELS_PER_PDF_UNIT = 96 / 72;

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

export interface PdfDocument {
  pageCount: number;
  /** Draws a page (numbered from 1) no wider than `maxWidth` CSS pixels, replacing what was there. */
  renderPage: (page: number, canvas: HTMLCanvasElement, maxWidth: number) => Render;
  close: () => Promise<void>;
}

/** How large to draw a page that is `width` × `height` PDF units. */
export function pageScale(
  width: number,
  height: number,
  maxWidth: number,
  pixelRatio: number,
): { css: number; pixelRatio: number } {
  const css = Math.min(CSS_PIXELS_PER_PDF_UNIT, maxWidth / width);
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
    renderPage(number, canvas, maxWidth) {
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
          maxWidth,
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
        canvas.style.width = `${String(Math.floor(size.width * scale.css))}px`;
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
