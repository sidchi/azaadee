import { useCallback, useEffect, useRef, useState } from "react";
import type { PdfDocument } from "./pdf/pdfDocument";

interface ReaderProps {
  name: string;
  document: PdfDocument;
  onOpen: () => void;
  onClose: () => void;
}

/** Shows one page at a time. Give it a `key` per document so that it starts again at page 1. */
export function Reader({ name, document, onOpen, onClose }: ReaderProps) {
  const [page, setPage] = useState(1);
  const [failedPage, setFailedPage] = useState<number | null>(null);
  const canvas = useRef<HTMLCanvasElement>(null);
  const viewport = useRef<HTMLDivElement>(null);
  const { pageCount } = document;

  const goTo = useCallback(
    (target: number) => {
      setPage(Math.min(Math.max(Math.trunc(target), 1), pageCount));
    },
    [pageCount],
  );

  useEffect(() => {
    if (!canvas.current || !viewport.current) {
      return;
    }
    const render = document.renderPage(page, canvas.current, viewport.current.clientWidth);
    render.done.then(
      () => {
        setFailedPage((failed) => (failed === page ? null : failed));
      },
      (error: unknown) => {
        console.error(`Could not draw page ${String(page)}`, error);
        setFailedPage(page);
      },
    );
    viewport.current.scrollTop = 0;
    return render.cancel;
  }, [document, page]);

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      // Leave the arrow keys alone while the page number is being typed.
      if (
        event.target instanceof HTMLInputElement ||
        event.ctrlKey ||
        event.metaKey ||
        event.altKey
      ) {
        return;
      }
      if (event.key === "ArrowLeft" || event.key === "PageUp") {
        event.preventDefault();
        goTo(page - 1);
      } else if (event.key === "ArrowRight" || event.key === "PageDown") {
        event.preventDefault();
        goTo(page + 1);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => {
      window.removeEventListener("keydown", onKey);
    };
  }, [goTo, page]);

  return (
    <main className="reader">
      <header>
        <button type="button" onClick={onClose}>
          Close
        </button>
        <button type="button" onClick={onOpen}>
          Open…
        </button>
        <h1 title={name}>{name}</h1>
        <nav aria-label="Pages">
          <button
            type="button"
            aria-label="Previous page"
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
            aria-label="Next page"
            disabled={page === pageCount}
            onClick={() => {
              goTo(page + 1);
            }}
          >
            ›
          </button>
        </nav>
      </header>
      <div className="page" ref={viewport}>
        {failedPage === page && <p role="alert">Page {page} is damaged and cannot be displayed.</p>}
        <canvas
          ref={canvas}
          role="img"
          aria-label={`Page ${String(page)} of ${String(pageCount)}`}
          hidden={failedPage === page}
        />
      </div>
    </main>
  );
}

/** The editable page number. A typed value takes effect on Enter or when the field loses focus. */
function PageNumber(props: { page: number; pageCount: number; onChange: (page: number) => void }) {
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
        aria-label="Page number"
        inputMode="numeric"
        value={draft}
        onChange={(event) => {
          setDraft(event.target.value);
        }}
        onBlur={commit}
      />
      <span> of {props.pageCount}</span>
    </form>
  );
}
