import { useEffect, useRef } from "react";
import { useI18n } from "../i18n/I18n";
import type { PdfDocument } from "../pdf/pdfDocument";

interface PageCanvasProps {
  document: PdfDocument;
  page: number;
  pageCount: number;
  /** Width in CSS pixels. The canvas keeps its old picture, stretched, until the new one is ready. */
  width: number;
  /** False until the page's real size is known, so that nothing is drawn into the wrong shape. */
  ready: boolean;
  onError?: () => void;
  className?: string;
}

/** One page drawn on a canvas. Drawing starts on mount, restarts when the width changes, and stops on unmount. */
export function PageCanvas(props: PageCanvasProps) {
  const { document, page, pageCount, width, ready, onError, className } = props;
  const { t } = useI18n();
  const canvas = useRef<HTMLCanvasElement>(null);
  const fail = useRef(onError);
  useEffect(() => {
    fail.current = onError;
  });
  const cssWidth = Math.round(width);

  useEffect(() => {
    if (!ready || !canvas.current) {
      return;
    }
    const render = document.renderPage(page, canvas.current, cssWidth);
    render.done.catch((error: unknown) => {
      console.error(`Could not draw page ${String(page)}`, error);
      fail.current?.();
    });
    return render.cancel;
  }, [document, page, cssWidth, ready]);

  return (
    <canvas
      ref={canvas}
      className={className}
      role="img"
      aria-label={t.pageLabel(page, pageCount)}
    />
  );
}
