import { useCallback, useEffect, useRef, useState } from "react";
import { onFileDrop, pickDocument, readDocument, type DocumentInfo } from "./documents";
import { openRecent, rememberDocument, type RecentDocument, type Remembered } from "./library";
import type { PdfDocument } from "./pdf/pdfDocument";

export interface Open {
  id: number;
  name: string;
  /** Identifies the contents, for bookmarks and highlights. */
  fingerprint: string;
  document: PdfDocument;
  /** The document's entry in the reading history, or `null` if it has none. */
  historyId: number | null;
  /** The page to start reading on. */
  initialPage: number;
}

/** Why a file did not open. Kept as the failure itself so that it is worded in whatever language is current when shown. */
export interface OpenFailure {
  failure: unknown;
  /** The file's name, when it is known. */
  name?: string;
}

async function remember(info: DocumentInfo, document: PdfDocument): Promise<Remembered | null> {
  try {
    return await rememberDocument(info.id, document.pageCount);
  } catch (error) {
    // History is a convenience: a document that cannot be remembered can still be read.
    console.error("Could not add the document to the reading history", error);
    return null;
  }
}

/**
 * The document being read, and the ways of replacing it. A file that fails to open leaves the current
 * document on screen. When opens overlap, the one started last wins.
 */
export function useOpenDocument(enabled: boolean) {
  const [current, setCurrent] = useState<Open | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<OpenFailure | null>(null);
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
      const entry = attempt === latest.current ? await remember(info, document) : null;
      if (attempt === latest.current) {
        setCurrent({
          id: info.id,
          name: info.name,
          fingerprint: info.fingerprint,
          document,
          historyId: entry?.id ?? null,
          initialPage: entry?.page ?? 1,
        });
      } else {
        await document.close();
      }
    } catch (failure) {
      console.error("Could not open the document", failure);
      if (attempt === latest.current) {
        setError({ failure, name: info.name });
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
      setError({ failure });
    }
  }, [load]);

  const reopen = useCallback(
    async (entry: RecentDocument) => {
      try {
        await load(await openRecent(entry.id));
      } catch (failure) {
        console.error("Could not open the document", failure);
        setError({ failure, name: entry.name });
      }
    },
    [load],
  );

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
          setError({ failure: outcome.error });
        }
      },
    });
  }, [enabled, load]);

  return { current, loading, error, dragging, open, reopen, close };
}
