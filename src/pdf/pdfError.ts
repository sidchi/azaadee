/** Why PDF.js could not show a file. Kept apart from it so that using this type does not load it. */
export class PdfError extends Error {
  constructor(
    readonly reason: "password" | "corrupt" | "unknown",
    cause: unknown,
  ) {
    super(`PDF could not be displayed (${reason})`, { cause });
    this.name = "PdfError";
  }
}
