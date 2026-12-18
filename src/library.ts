import { invoke } from "@tauri-apps/api/core";
import type { DocumentInfo } from "./documents";

/** An entry in the reading history. Mirrors `RecentDocument` in `src-tauri/src/library.rs`. */
export interface RecentDocument {
  id: number;
  name: string;
  page: number;
  pageCount: number;
}

/** A document's history entry and the page to start it on. Mirrors `Remembered` in `library.rs`. */
export interface Remembered {
  id: number;
  page: number;
}

/**
 * Adds a document that has opened successfully to the history. `id` is the `DocumentInfo` id. Resolves
 * to `null` if the document cannot be remembered.
 */
export function rememberDocument(id: number, pageCount: number): Promise<Remembered | null> {
  return invoke<Remembered | null>("remember_document", { id, pageCount });
}

export function recentDocuments(): Promise<RecentDocument[]> {
  return invoke<RecentDocument[]>("recent_documents");
}

/** Reads a document from the history again. `id` is the history entry's id; paths stay in Rust. */
export function openRecent(id: number): Promise<DocumentInfo> {
  return invoke<DocumentInfo>("open_recent", { id });
}

export function savePosition(id: number, page: number): Promise<void> {
  return invoke<undefined>("save_position", { id, page });
}

export function removeRecent(id: number): Promise<void> {
  return invoke<undefined>("remove_recent", { id });
}

export function clearHistory(): Promise<void> {
  return invoke<undefined>("clear_history");
}
