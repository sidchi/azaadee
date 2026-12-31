import { invoke } from "@tauri-apps/api/core";
import type { Rect } from "./pdf/textTypes";

/*
 * Bookmarks and highlights, as the Rust side keeps them (`src-tauri/src/annotations.rs`). A document is
 * named by the fingerprint that came with it when it was opened, never by a path.
 */

export interface NewHighlight {
  page: number;
  /** In PDF units from the top-left corner of the displayed page, so that zoom does not matter. */
  rects: Rect[];
  quote: string;
}

export interface Highlight extends NewHighlight {
  id: number;
}

export interface Annotations {
  /** Bookmarked page numbers, in order. */
  bookmarks: number[];
  /** In page order. */
  highlights: Highlight[];
}

export interface TransferCount {
  bookmarks: number;
  highlights: number;
}

/** Why an export or import failed. Mirrors `TransferError` in `src-tauri/src/transfer.rs`. */
export const TRANSFER_ERRORS = [
  "unavailable",
  "unreadable",
  "unwritable",
  "tooLarge",
  "notAnnotations",
  "newerVersion",
] as const;
export type TransferError = (typeof TRANSFER_ERRORS)[number];

export function listAnnotations(document: string): Promise<Annotations> {
  return invoke<Annotations>("list_annotations", { document });
}

export function setPageBookmark(
  document: string,
  page: number,
  bookmarked: boolean,
): Promise<void> {
  return invoke<undefined>("set_page_bookmark", { document, page, bookmarked });
}

/** Stores a highlight. The same passage highlighted again resolves to the one already stored. */
export function createHighlight(document: string, highlight: NewHighlight): Promise<Highlight> {
  return invoke<Highlight>("create_highlight", { document, highlight });
}

export function deleteHighlight(id: number): Promise<void> {
  return invoke<undefined>("delete_highlight", { id });
}

/** Saves to a file the user picks; `null` for every document. Resolves to `null` if they cancel. */
export function exportAnnotations(document: string | null): Promise<TransferCount | null> {
  return invoke<TransferCount | null>("export_annotations", { document });
}

/** Adds the contents of a file the user picks. Resolves to `null` if they cancel. */
export function importAnnotations(): Promise<TransferCount | null> {
  return invoke<TransferCount | null>("import_annotations");
}
