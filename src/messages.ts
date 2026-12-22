import type { OpenError } from "./documents";
import type { Catalog } from "./i18n/en";
import { PdfError } from "./pdf/pdfError";

function isOpenError(error: unknown): error is OpenError {
  return typeof error === "object" && error !== null && "kind" in error;
}

/** Says what went wrong, in the reader's language and in words they can act on. */
export function describeError(t: Catalog, error: unknown, name?: string): string {
  const file = name ? t.quoted(name) : t.thatFile;
  if (error instanceof PdfError) {
    switch (error.reason) {
      case "password":
        return t.errorPassword(file);
      case "corrupt":
        return t.errorCorrupt(file);
      case "unknown":
        break;
    }
  } else if (isOpenError(error)) {
    switch (error.kind) {
      case "notPdf":
        return t.errorNotPdf(file);
      case "tooLarge":
        return t.errorTooLarge(file, Math.floor(error.limitBytes / 1024 / 1024));
      case "notAFile":
        return t.errorNotAFile;
      case "unreadable":
        return t.errorUnreadable(file);
      case "superseded":
        break;
    }
  }
  return t.errorUnknown(file);
}
