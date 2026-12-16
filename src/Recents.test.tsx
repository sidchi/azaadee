import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { clearHistory, recentDocuments, removeRecent, type RecentDocument } from "./library";
import { Recents } from "./Recents";

vi.mock("./library", () => ({
  clearHistory: vi.fn(),
  recentDocuments: vi.fn(),
  removeRecent: vi.fn(),
}));

const bill: RecentDocument = { id: 1, name: "bill.pdf", page: 2, pageCount: 3 };
const textbook: RecentDocument = { id: 2, name: "textbook.pdf", page: 212, pageCount: 480 };

beforeEach(() => {
  vi.mocked(recentDocuments).mockReset().mockResolvedValue([textbook, bill]);
  vi.mocked(removeRecent).mockReset().mockResolvedValue();
  vi.mocked(clearHistory).mockReset().mockResolvedValue();
  vi.spyOn(console, "error").mockImplementation(() => undefined);
});

afterEach(() => {
  vi.restoreAllMocks();
});

async function show(onOpen = vi.fn()) {
  const view = render(<Recents onOpen={onOpen} />);
  await screen.findByRole("heading", { name: "Recent" });
  return { ...view, onOpen };
}

describe("Recents", () => {
  it("lists documents in the order given, with the reader's place in each", async () => {
    await show();

    const items = screen.getAllByRole("listitem");
    expect(items).toHaveLength(2);
    expect(items[0]).toHaveTextContent("textbook.pdf");
    expect(items[0]).toHaveTextContent("Page 212 of 480");
    expect(items[1]).toHaveTextContent("bill.pdf");
  });

  it("opens the entry that is clicked", async () => {
    const { onOpen } = await show();

    fireEvent.click(screen.getByRole("button", { name: /^textbook\.pdf/ }));

    expect(onOpen).toHaveBeenCalledWith(textbook);
  });

  it("shows nothing when the history is empty", async () => {
    vi.mocked(recentDocuments).mockResolvedValue([]);
    const { container } = render(<Recents onOpen={vi.fn()} />);

    await waitFor(() => {
      expect(recentDocuments).toHaveBeenCalled();
    });
    expect(container).toBeEmptyDOMElement();
  });

  it("shows nothing when the history cannot be read", async () => {
    vi.mocked(recentDocuments).mockRejectedValue(new Error("unavailable"));
    const { container } = render(<Recents onOpen={vi.fn()} />);

    await waitFor(() => {
      expect(console.error).toHaveBeenCalled();
    });
    expect(container).toBeEmptyDOMElement();
  });

  it("removes one entry", async () => {
    await show();

    fireEvent.click(screen.getByRole("button", { name: "Remove bill.pdf from recent documents" }));

    await waitFor(() => {
      expect(screen.queryByText("bill.pdf")).not.toBeInTheDocument();
    });
    expect(removeRecent).toHaveBeenCalledWith(1);
    expect(screen.getByText("textbook.pdf")).toBeInTheDocument();
  });

  it("keeps the entry and says so when removing fails", async () => {
    vi.mocked(removeRecent).mockRejectedValue(new Error("locked"));
    await show();

    fireEvent.click(screen.getByRole("button", { name: "Remove bill.pdf from recent documents" }));

    expect(await screen.findByRole("alert")).toHaveTextContent("could not be removed");
    expect(screen.getByText("bill.pdf")).toBeInTheDocument();
  });

  it("clears the history only after confirmation", async () => {
    const { container } = await show();

    fireEvent.click(screen.getByRole("button", { name: "Clear history…" }));
    expect(clearHistory).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: "Clear history" }));

    await waitFor(() => {
      expect(container).toBeEmptyDOMElement();
    });
    expect(clearHistory).toHaveBeenCalledOnce();
  });

  it("can back out of clearing", async () => {
    await show();

    fireEvent.click(screen.getByRole("button", { name: "Clear history…" }));
    fireEvent.click(screen.getByRole("button", { name: "Cancel" }));

    expect(clearHistory).not.toHaveBeenCalled();
    expect(screen.getAllByRole("listitem")).toHaveLength(2);
  });

  it("does not pretend the history is gone when clearing fails", async () => {
    vi.mocked(clearHistory).mockRejectedValue(new Error("locked"));
    await show();

    fireEvent.click(screen.getByRole("button", { name: "Clear history…" }));
    fireEvent.click(screen.getByRole("button", { name: "Clear history" }));

    expect(await screen.findByRole("alert")).toHaveTextContent("could not be cleared");
    expect(screen.getAllByRole("listitem")).toHaveLength(2);
  });
});
