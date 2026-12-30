import { invoke } from "@tauri-apps/api/core";
import { getCurrentWebviewWindow } from "@tauri-apps/api/webviewWindow";

/** An opened document. Mirrors `DocumentInfo` in `src-tauri/src/open.rs`. */
export interface DocumentInfo {
  id: number;
  name: string;
  sizeBytes: number;
  /** SHA-256 of the contents. Bookmarks and highlights are filed under it. */
  fingerprint: string;
}

/** Why a file was refused. Mirrors `OpenError` in `src-tauri/src/document.rs`. */
export type OpenError =
  | { kind: "notAFile" }
  | { kind: "unreadable" }
  | { kind: "tooLarge"; limitBytes: number }
  | { kind: "notPdf" }
  | { kind: "superseded" };

export type DropOutcome =
  { status: "opened"; document: DocumentInfo } | { status: "failed"; error: OpenError };

/** Shows the native file dialog. Resolves to `null` if the user cancels. */
export function pickDocument(): Promise<DocumentInfo | null> {
  return invoke<DocumentInfo | null>("pick_document");
}

export function readDocument(id: number): Promise<ArrayBuffer> {
  return invoke<ArrayBuffer>("read_document", { id });
}

/**
 * Listens for files dragged onto the window. The Rust side reads them, so the page never sees a path.
 * Returns a function that stops listening.
 */
export function onFileDrop(handlers: {
  dragging: (active: boolean) => void;
  dropped: (outcome: DropOutcome) => void;
}): () => void {
  const window = getCurrentWebviewWindow();
  const listeners = Promise.all([
    window.listen<boolean>("document-drag", (event) => {
      handlers.dragging(event.payload);
    }),
    window.listen<DropOutcome>("document-dropped", (event) => {
      handlers.dropped(event.payload);
    }),
  ]);
  listeners.catch((error: unknown) => {
    console.error("Drag and drop is unavailable", error);
  });
  return () => {
    void listeners.then((unlisten) => {
      unlisten.forEach((stop) => {
        stop();
      });
    });
  };
}
