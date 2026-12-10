import type { OpenError } from "./documents";
import { PdfError } from "./pdf/pdfError";

function isOpenError(error: unknown): error is OpenError {
  return typeof error === "object" && error !== null && "kind" in error;
}

/** Says what went wrong in words the reader can act on. */
export function describeError(error: unknown, name?: string): string {
  const file = name ? `“${name}”` : "That file";
  if (error instanceof PdfError) {
    switch (error.reason) {
      case "password":
        return `${file} is protected with a password. Password-protected PDFs cannot be opened yet.`;
      case "corrupt":
        return `${file} is damaged and cannot be displayed. Try downloading or copying it again.`;
      case "unknown":
        break;
    }
  } else if (isOpenError(error)) {
    switch (error.kind) {
      case "notPdf":
        return `${file} is not a PDF.`;
      case "tooLarge":
        return `${file} is too large. The limit is ${String(Math.floor(error.limitBytes / 1024 / 1024))} MB.`;
      case "notAFile":
        return "Only files can be opened, not folders.";
      case "unreadable":
        return `${file} could not be read. Check that it still exists and that you may open it.`;
      case "superseded":
        break;
    }
  }
  return `${file} could not be opened.`;
}
