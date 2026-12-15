// @vitest-environment node
// Parses with the real PDF.js, which in Node runs on the main thread instead of in a worker.
import { describe, expect, it, vi } from "vitest";
import { syntheticPdf } from "../test/syntheticPdf";
import { MAX_CANVAS_PIXELS, openPdf, pageScale } from "./pdfDocument";
import { PdfError } from "./pdfError";

// Vite's `?url` import is a path for the browser; Node needs the module itself.
vi.mock("pdfjs-dist/legacy/build/pdf.worker.min.mjs?url", () => ({
  default: "pdfjs-dist/legacy/build/pdf.worker.min.mjs",
}));
vi.stubGlobal("document", { baseURI: "http://localhost/" });

const bytes = (text: string): ArrayBuffer => new TextEncoder().encode(text).buffer;

async function failure(data: ArrayBuffer): Promise<PdfError> {
  const error: unknown = await openPdf(data).then(
    () => undefined,
    (reason: unknown) => reason,
  );
  expect(error).toBeInstanceOf(PdfError);
  return error as PdfError;
}

describe("openPdf", () => {
  it("counts the pages", async () => {
    const pdf = await openPdf(syntheticPdf({ pages: 3 }));

    expect(pdf.pageCount).toBe(3);
    await pdf.close();
  });

  it("reports the size of each page, which the reader needs to lay out a long scroll", async () => {
    const pdf = await openPdf(syntheticPdf({ pages: 2 }));

    await expect(pdf.pageSize(2)).resolves.toEqual({ width: 200, height: 300 });
    await expect(pdf.pageSize(9)).rejects.toBeInstanceOf(PdfError);
    await pdf.close();
  });

  it("reports a password-protected file", async () => {
    expect((await failure(syntheticPdf({ encrypted: true }))).reason).toBe("password");
  });

  it.each([
    ["has a header and nothing else", "%PDF-1.7\n"],
    ["is noise after the header", `%PDF-1.7\n${"\u0001garbage".repeat(50)}`],
    ["has no pages", "%PDF-1.7\n1 0 obj << /Type /Catalog >> endobj\ntrailer << /Root 1 0 R >>"],
  ])("reports a file that %s as corrupt", async (_, contents) => {
    expect((await failure(bytes(contents))).reason).toBe("corrupt");
  });
});

describe("pageScale", () => {
  const a4 = [595, 842] as const;

  it("scales a page to the width asked for", () => {
    expect(pageScale(...a4, 297.5, 2)).toEqual({ css: 0.5, pixelRatio: 2 });
    expect(pageScale(...a4, 1190, 1)).toEqual({ css: 2, pixelRatio: 1 });
  });

  it("gives up sharpness rather than exceed the canvas limit", () => {
    const [width, height] = [10_000, 10_000];

    const scale = pageScale(width, height, 8000, 3);

    const side = width * scale.css * scale.pixelRatio;
    expect(side * (height * scale.css * scale.pixelRatio)).toBeCloseTo(MAX_CANVAS_PIXELS, 0);
  });
});
