/**
 * The English message catalog, and the shape every other language has to match.
 *
 * Messages that need a value are functions, so each language decides where the value goes and how a count
 * is worded (English "1 page" and Hindi "1 पृष्ठ" do not order their words alike). A language that leaves
 * a message out, or gives it different parameters, fails type-checking (see `Catalog`).
 */
export const en = {
  // Home screen
  tagline: "A free document reader that works offline.",
  promiseNoAds: "No ads",
  promiseNoAccount: "No account",
  promiseOnDevice: "Your documents stay on your device",
  openPdf: "Open a PDF",
  dragHint: "or drag one onto this window",
  desktopOnly: "Run the desktop app to open files.",
  opening: "Opening…",
  dropToOpen: "Drop the PDF to open it",
  language: "Language",

  // Reading history
  recent: "Recent",
  recentPage: (page: number, pageCount: number) => `Page ${String(page)} of ${String(pageCount)}`,
  removeRecent: (name: string) => `Remove ${name} from recent documents`,
  clearHistoryGroup: "Clear history",
  clearHistoryPrompt:
    "Forget all recent documents and your place in them? Your files are not deleted.",
  clearHistoryConfirm: "Clear history",
  clearHistoryStart: "Clear history…",
  cancel: "Cancel",
  removeRecentFailed: "That document could not be removed from the list. Try again.",
  clearHistoryFailed: "The history could not be cleared. Try again.",

  // Reader toolbar
  close: "Close",
  open: "Open…",
  thumbnails: "Thumbnails",
  outline: "Outline",
  search: "Search",
  zoomGroup: "Zoom",
  zoomOut: "Zoom out",
  zoomIn: "Zoom in",
  zoomMode: "Zoom mode",
  currentZoom: "Current zoom",
  zoomAuto: "Automatic",
  zoomFitWidth: "Fit width",
  zoomFitPage: "Fit page",
  zoomActual: "Actual size",
  pagesNav: "Pages",
  previousPage: "Previous page",
  nextPage: "Next page",
  pageNumber: "Page number",
  /** Follows the page number field. The leading space is part of the message. */
  ofPageCount: (pageCount: number) => ` of ${String(pageCount)}`,
  documentPages: "Document pages",

  // Page, thumbnails and outline
  pageLabel: (page: number, pageCount: number) => `Page ${String(page)} of ${String(pageCount)}`,
  goToPage: (page: number) => `Go to page ${String(page)}`,
  outlineEntry: (title: string, page: number) => `${title} (page ${String(page)})`,

  // Search
  searchInDocument: "Search in document",
  findPlaceholder: "Find in document",
  searchResult: "Search result",
  previousMatch: "Previous match",
  nextMatch: "Next match",
  closeSearch: "Close search",
  noMatches: "No matches",
  searchingProgress: (searched: number, pageCount: number) =>
    `Searching… ${String(searched)} of ${String(pageCount)} pages`,
  matchPosition: (position: number, total: number, truncated: boolean) =>
    `${String(position)} of ${String(total)}${truncated ? "+" : ""}`,
  stillSearching: (position: string) => `${position} · searching…`,

  // Errors when opening a file. `file` is the file's name in quotes, or `thatFile`.
  thatFile: "That file",
  quoted: (name: string) => `“${name}”`,
  errorPassword: (file: string) =>
    `${file} is protected with a password. Password-protected PDFs cannot be opened yet.`,
  errorCorrupt: (file: string) =>
    `${file} is damaged and cannot be displayed. Try downloading or copying it again.`,
  errorNotPdf: (file: string) => `${file} is not a PDF.`,
  errorTooLarge: (file: string, limitMegabytes: number) =>
    `${file} is too large. The limit is ${String(limitMegabytes)} MB.`,
  errorNotAFile: "Only files can be opened, not folders.",
  errorUnreadable: (file: string) =>
    `${file} could not be read. Check that it still exists and that you may open it.`,
  errorUnknown: (file: string) => `${file} could not be opened.`,
};

/** What a language has to provide: every message of `en`, with the same parameters, and text in place of English. */
export type Catalog = {
  [K in keyof typeof en]: (typeof en)[K] extends string ? string : (typeof en)[K];
};
