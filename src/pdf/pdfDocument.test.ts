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

describe("page text", () => {
  const text = [["Hello world", "second line"], ["Page two (with brackets)"]];

  it("returns each piece of text with a box in top-left page units", async () => {
    const pdf = await openPdf(syntheticPdf({ pages: 2, text }));

    const { runs } = await pdf.pageText(1);

    expect(runs.map((run) => run.text)).toEqual(["Hello world", "second line"]);
    const [first, second] = runs;
    // The page is 300 high; the first line's baseline is at y = 260, so its box ends there.
    expect(first?.x).toBeCloseTo(20);
    expect(first?.y).toBeGreaterThan(300 - 260 - 14);
    expect(first?.y).toBeLessThan(300 - 260);
    expect(first?.width).toBeGreaterThan(40);
    expect(first?.horizontal).toBe(true);
    // Lower on the page means larger y.
    expect(second?.y).toBeGreaterThan(first?.y ?? Infinity);
    await pdf.close();
  });

  it("reads the text of any page, and reports a missing one", async () => {
    const pdf = await openPdf(syntheticPdf({ pages: 2, text }));

    expect((await pdf.pageText(2)).runs[0]?.text).toBe("Page two (with brackets)");
    await expect(pdf.pageText(9)).rejects.toBeInstanceOf(PdfError);
    await pdf.close();
  });

  it("returns no runs for a page without text", async () => {
    const pdf = await openPdf(syntheticPdf({ pages: 1 }));

    await expect(pdf.pageText(1)).resolves.toEqual({ runs: [] });
    await pdf.close();
  });
});

describe("outline", () => {
  it("is empty when the document has none", async () => {
    const pdf = await openPdf(syntheticPdf({ pages: 2 }));

    await expect(pdf.outline()).resolves.toEqual([]);
    await pdf.close();
  });

  it("resolves direct and named destinations to page numbers, keeping the nesting", async () => {
    const pdf = await openPdf(
      syntheticPdf({
        pages: 4,
        outline: [
          { title: "Preface", page: 1 },
          {
            title: "Part I",
            page: 2,
            children: [{ title: "Chapter 1", page: 3, named: true }, { title: "Notes" }],
          },
          { title: "Index", page: 4 },
        ],
      }),
    );

    await expect(pdf.outline()).resolves.toEqual([
      { title: "Preface", page: 1, children: [] },
      {
        title: "Part I",
        page: 2,
        children: [
          { title: "Chapter 1", page: 3, children: [] },
          { title: "Notes", page: null, children: [] },
        ],
      },
      { title: "Index", page: 4, children: [] },
    ]);
    await pdf.close();
  });
});
