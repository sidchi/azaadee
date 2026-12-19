import { useEffect, useRef } from "react";
import type { PdfDocument } from "../pdf/pdfDocument";

interface TextLayerProps {
  document: PdfDocument;
  page: number;
  /** Width of the page in CSS pixels. */
  width: number;
  ready: boolean;
}

/**
 * Invisible text over a page, so that it can be selected and copied. It is not needed to read the page, so
 * a failure is logged and the page simply stays unselectable.
 */
export function TextLayer({ document, page, width, ready }: TextLayerProps) {
  const container = useRef<HTMLDivElement>(null);
  const cssWidth = Math.round(width);

  useEffect(() => {
    const node = container.current;
    if (!ready || !node) {
      return;
    }
    const render = document.renderTextLayer(page, node, cssWidth);
    render.done.catch((error: unknown) => {
      console.error(`Could not lay out the text of page ${String(page)}`, error);
    });
    return () => {
      render.cancel();
      node.replaceChildren();
    };
  }, [document, page, cssWidth, ready]);

  return <div ref={container} className="textLayer" />;
}
