import { emit } from "@tauri-apps/api/event";
import { clearMocks, mockIPC, mockWindows } from "@tauri-apps/api/mocks";
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { App } from "./App";
import type { DocumentInfo, DropOutcome } from "./documents";
import { openPdf, type PdfDocument } from "./pdf/pdfDocument";
import { PdfError } from "./pdf/pdfError";

// jsdom cannot draw, so PDF.js is replaced here; `pdf/pdfDocument.test.ts` exercises the real one.
vi.mock("./pdf/pdfDocument", async (original) => ({
  ...(await original<typeof import("./pdf/pdfDocument")>()),
  openPdf: vi.fn(),
}));

const info = (id: number, name: string): DocumentInfo => ({ id, name, sizeBytes: 100 });

function pdf(): PdfDocument {
  return {
    pageCount: 3,
    pageSize: () => Promise.resolve({ width: 200, height: 300 }),
    renderPage: () => ({ done: Promise.resolve(), cancel: () => undefined }),
    close: vi.fn(() => Promise.resolve()),
  };
}

/** Stands in for the Rust side; `pick` is what the next trip through the file dialog returns. */
let pick: () => DocumentInfo | null;

beforeEach(() => {
  vi.stubGlobal("isTauri", true);
  mockWindows("main");
  mockIPC(
    (command) => {
      if (command === "pick_document") {
        return pick();
      }
      return command === "read_document" ? new ArrayBuffer(8) : null;
    },
    { shouldMockEvents: true },
  );
  vi.spyOn(console, "error").mockImplementation(() => undefined);
  vi.mocked(openPdf).mockReset();
});

afterEach(async () => {
  // Unmount, and let the app stop listening, while the mocked event system still exists.
  cleanup();
  await new Promise((resolve) => setTimeout(resolve));
  clearMocks();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

const openButton = () => screen.getByRole("button", { name: /open/i });
const title = (name: string) => screen.findByRole("heading", { level: 1, name });

async function drop(outcome: DropOutcome) {
  await act(() => emit("document-dropped", outcome));
}

describe("opening a document", () => {
  it("reads the file chosen in the dialog, and closes it again", async () => {
    const document = pdf();
    vi.mocked(openPdf).mockResolvedValue(document);
    pick = () => info(1, "bill.pdf");
    render(<App />);

    fireEvent.click(openButton());

    expect(await title("bill.pdf")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Close" }));
    expect(screen.getByRole("button", { name: "Open a PDF" })).toBeInTheDocument();
    expect(document.close).toHaveBeenCalled();
  });

  it("does nothing when the dialog is cancelled", () => {
    pick = () => null;
    render(<App />);

    fireEvent.click(openButton());

    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
    expect(openPdf).not.toHaveBeenCalled();
  });

  it("explains why the native side refused a file", async () => {
    pick = () => {
      // eslint-disable-next-line @typescript-eslint/only-throw-error -- commands reject with plain data
      throw { kind: "tooLarge", limitBytes: 200 * 1024 * 1024 };
    };
    render(<App />);

    fireEvent.click(openButton());

    expect(await screen.findByRole("alert")).toHaveTextContent("The limit is 200 MB.");
  });

  it.each([
    ["password", "protected with a password"],
    ["corrupt", "is damaged"],
    ["unknown", "could not be opened"],
  ] as const)("explains a %s failure from the renderer", async (reason, message) => {
    vi.mocked(openPdf).mockRejectedValue(new PdfError(reason, undefined));
    pick = () => info(1, "bad.pdf");
    render(<App />);

    fireEvent.click(openButton());

    expect(await screen.findByRole("alert")).toHaveTextContent(message);
    expect(screen.getByRole("alert")).toHaveTextContent("bad.pdf");
  });

  it("opens a dropped file", async () => {
    vi.mocked(openPdf).mockResolvedValue(pdf());
    render(<App />);

    await drop({ status: "opened", document: info(1, "dropped.pdf") });

    expect(await title("dropped.pdf")).toBeInTheDocument();
  });

  it("keeps the current document when the next one fails", async () => {
    const document = pdf();
    vi.mocked(openPdf).mockResolvedValue(document);
    render(<App />);
    await drop({ status: "opened", document: info(1, "kept.pdf") });
    await title("kept.pdf");

    await drop({ status: "failed", error: { kind: "notPdf" } });

    expect(screen.getByRole("alert")).toHaveTextContent("That file is not a PDF.");
    expect(await title("kept.pdf")).toBeInTheDocument();
    expect(document.close).not.toHaveBeenCalled();
  });

  it("lets the latest open win when an earlier one finishes late", async () => {
    const slow = pdf();
    let finishSlow: (document: PdfDocument) => void = () => undefined;
    vi.mocked(openPdf)
      .mockReturnValueOnce(new Promise((resolve) => (finishSlow = resolve)))
      .mockResolvedValueOnce(pdf());
    render(<App />);

    await drop({ status: "opened", document: info(1, "slow.pdf") });
    await drop({ status: "opened", document: info(2, "fast.pdf") });
    await title("fast.pdf");
    await act(() => {
      finishSlow(slow);
      return Promise.resolve();
    });

    expect(await title("fast.pdf")).toBeInTheDocument();
    expect(slow.close).toHaveBeenCalled();
  });

  it("shows that a drag will be accepted", async () => {
    render(<App />);

    await act(() => emit("document-drag", true));

    expect(screen.getByRole("status")).toHaveTextContent("Drop the PDF to open it");
  });
});
