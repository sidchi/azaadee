function countEnglish(count: number, noun: string): string {
  return `${String(count)} ${noun}${count === 1 ? "" : "s"}`;
}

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
    "Forget all recent documents and your place in them? Your files, bookmarks and highlights are kept.",
  clearHistoryConfirm: "Clear history",
  clearHistoryStart: "Clear history…",
  cancel: "Cancel",
  removeRecentFailed: "That document could not be removed from the list. Try again.",
  clearHistoryFailed: "The history could not be cleared. Try again.",

  // Bookmarks and highlights
  bookmark: "Bookmark",
  highlight: "Highlight",
  marks: "Marks",
  marksPanel: "Bookmarks and highlights",
  bookmarksHeading: "Bookmarks",
  highlightsHeading: "Highlights",
  noBookmarks: "No bookmarks yet. Press b to bookmark the page you are on.",
  noHighlights: "No highlights yet. Select some text, then press h.",
  markPage: (page: number) => `Page ${String(page)}`,
  removeBookmark: (page: number) => `Remove the bookmark on page ${String(page)}`,
  removeHighlight: (quote: string, page: number) =>
    `Remove the highlight “${quote}” on page ${String(page)}`,
  selectTextFirst: "Select some text on a page first, then highlight it.",
  marksLoadFailed: "Bookmarks and highlights could not be read. You can still read the document.",
  marksSaveFailed: "That change could not be saved. Try again.",
  exportMarks: "Export…",
  importMarks: "Import…",
  exportAllMarks: "Export bookmarks and highlights…",
  importAllMarks: "Import bookmarks and highlights…",
  exported: (bookmarks: number, highlights: number) =>
    `Exported ${countEnglish(bookmarks, "bookmark")} and ${countEnglish(highlights, "highlight")}.`,
  imported: (bookmarks: number, highlights: number) =>
    `Added ${countEnglish(bookmarks, "bookmark")} and ${countEnglish(highlights, "highlight")}.`,
  transferError: {
    unavailable: "Bookmarks and highlights are not available on this device right now.",
    unreadable: "That file could not be read.",
    unwritable: "The file could not be saved. Choose another folder and try again.",
    tooLarge: "There is too much in that file. The limit is 20 MB.",
    notAnnotations: "That file is not an Azaadee export, or it is damaged. Nothing was added.",
    newerVersion: "That file was made by a newer version of Azaadee. Update the app to import it.",
  },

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
  [K in keyof typeof en]: (typeof en)[K] extends string
    ? string
    : (typeof en)[K] extends (...parameters: never) => string
      ? (typeof en)[K]
      : { [Key in keyof (typeof en)[K]]: string };
};
