import { useCallback, useEffect, useRef, useState } from "react";
import { onFileDrop, pickDocument, readDocument, type DocumentInfo } from "./documents";
import { describeError } from "./messages";
import type { PdfDocument } from "./pdf/pdfDocument";

export interface Open {
  id: number;
  name: string;
  document: PdfDocument;
}

/**
 * The document being read, and the ways of replacing it. A file that fails to open leaves the current
 * document on screen. When opens overlap, the one started last wins.
 */
export function useOpenDocument(enabled: boolean) {
  const [current, setCurrent] = useState<Open | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [dragging, setDragging] = useState(false);
  const latest = useRef(0);

  const load = useCallback(async (info: DocumentInfo) => {
    const attempt = ++latest.current;
    setLoading(true);
    setError(null);
    try {
      // PDF.js is most of the app's code, so it is loaded when first needed rather than at startup.
      const [{ openPdf }, data] = await Promise.all([
        import("./pdf/pdfDocument"),
        readDocument(info.id),
      ]);
      const document = await openPdf(data);
      if (attempt === latest.current) {
        setCurrent({ id: info.id, name: info.name, document });
      } else {
        await document.close();
      }
    } catch (failure) {
      console.error("Could not open the document", failure);
      if (attempt === latest.current) {
        setError(describeError(failure, info.name));
      }
    } finally {
      if (attempt === latest.current) {
        setLoading(false);
      }
    }
  }, []);

  const open = useCallback(async () => {
    try {
      const info = await pickDocument();
      if (info) {
        await load(info);
      }
    } catch (failure) {
      console.error("Could not open the document", failure);
      setError(describeError(failure));
    }
  }, [load]);

  const close = useCallback(() => {
    latest.current++;
    setCurrent(null);
    setLoading(false);
    setError(null);
  }, []);

  // Frees the worker's memory once a document has left the screen.
  useEffect(() => {
    const document = current?.document;
    return () => {
      void document?.close();
    };
  }, [current]);

  useEffect(() => {
    if (!enabled) {
      return;
    }
    return onFileDrop({
      dragging: setDragging,
      dropped: (outcome) => {
        if (outcome.status === "opened") {
          void load(outcome.document);
        } else {
          setError(describeError(outcome.error));
        }
      },
    });
  }, [enabled, load]);

  return { current, loading, error, dragging, open, close };
}
