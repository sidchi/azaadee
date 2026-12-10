import { fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { PdfDocument } from "./pdf/pdfDocument";
import { Reader } from "./Reader";

afterEach(() => {
  vi.restoreAllMocks();
});

function setUp(options: { pageCount?: number; brokenPage?: number } = {}) {
  const cancel = vi.fn();
  const renderPage = vi.fn<PdfDocument["renderPage"]>((page) => ({
    done: page === options.brokenPage ? Promise.reject(new Error("bad page")) : Promise.resolve(),
    cancel,
  }));
  const document: PdfDocument = {
    pageCount: options.pageCount ?? 5,
    renderPage,
    close: () => Promise.resolve(),
  };
  const view = render(
    <Reader name="a.pdf" document={document} onOpen={vi.fn()} onClose={vi.fn()} />,
  );
  const shown = () => renderPage.mock.lastCall?.[0];
  return { ...view, shown, cancel };
}

const field = () => screen.getByRole("textbox", { name: "Page number" });
const previous = () => screen.getByRole("button", { name: "Previous page" });
const next = () => screen.getByRole("button", { name: "Next page" });

describe("Reader", () => {
  it("starts at the first page", () => {
    const { shown } = setUp();

    expect(shown()).toBe(1);
    expect(screen.getByRole("img", { name: "Page 1 of 5" })).toBeInTheDocument();
    expect(previous()).toBeDisabled();
  });

  it("steps with the buttons and cancels the page it leaves", () => {
    const { shown, cancel } = setUp({ pageCount: 2 });

    fireEvent.click(next());

    expect(shown()).toBe(2);
    expect(cancel).toHaveBeenCalled();
    expect(next()).toBeDisabled();
  });

  it("steps with the arrow and page keys, stopping at the ends", () => {
    const { shown } = setUp({ pageCount: 2 });

    fireEvent.keyDown(window, { key: "ArrowLeft" });
    expect(shown()).toBe(1);
    fireEvent.keyDown(window, { key: "PageDown" });
    fireEvent.keyDown(window, { key: "ArrowRight" });
    expect(shown()).toBe(2);
    fireEvent.keyDown(window, { key: "PageUp" });
    expect(shown()).toBe(1);
  });

  it.each([
    ["4", 4],
    ["99", 5],
    ["-3", 1],
    ["two", 1],
    ["", 1],
  ])("handles %j typed as a page number", (typed, expected) => {
    const { shown } = setUp();

    fireEvent.change(field(), { target: { value: typed } });
    fireEvent.submit(field());

    expect(shown()).toBe(expected);
    expect(field()).toHaveValue(String(expected));
  });

  it("does not turn pages while the page number is being edited", () => {
    const { shown } = setUp();

    fireEvent.keyDown(field(), { key: "ArrowRight" });

    expect(shown()).toBe(1);
  });

  it("says so when a page cannot be drawn, and recovers on the next", async () => {
    vi.spyOn(console, "error").mockImplementation(() => undefined);
    setUp({ brokenPage: 1 });

    expect(await screen.findByRole("alert")).toHaveTextContent("Page 1 is damaged");
    fireEvent.click(next());

    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
  });
});
