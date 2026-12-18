import { act, renderHook } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { savePosition } from "./library";
import { SAVE_DELAY_MS, useReadingPosition } from "./useReadingPosition";

vi.mock("./library", () => ({ savePosition: vi.fn() }));

beforeEach(() => {
  vi.useFakeTimers();
  vi.mocked(savePosition).mockReset().mockResolvedValue();
});

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

const setUp = (id: number | null = 7, initialPage = 1) =>
  renderHook(() => useReadingPosition(id, initialPage));

describe("useReadingPosition", () => {
  it("saves once the page has held still, and only the last page", () => {
    const { result } = setUp();

    for (const page of [2, 3, 4]) {
      result.current(page);
      vi.advanceTimersByTime(SAVE_DELAY_MS - 1);
    }
    expect(savePosition).not.toHaveBeenCalled();

    vi.advanceTimersByTime(1);
    expect(savePosition).toHaveBeenCalledExactlyOnceWith(7, 4);
  });

  it("writes nothing when the reader ends up where they started", () => {
    const { result } = setUp(7, 12);

    result.current(13);
    result.current(12);
    vi.advanceTimersByTime(SAVE_DELAY_MS);

    expect(savePosition).not.toHaveBeenCalled();
  });

  it("saves at once when the document is closed", () => {
    const { result, unmount } = setUp();

    result.current(9);
    unmount();

    expect(savePosition).toHaveBeenCalledExactlyOnceWith(7, 9);
  });

  it("saves at once when the window is hidden", () => {
    vi.spyOn(document, "visibilityState", "get").mockReturnValue("hidden");
    const { result } = setUp();

    result.current(5);
    act(() => {
      document.dispatchEvent(new Event("visibilitychange"));
    });

    expect(savePosition).toHaveBeenCalledExactlyOnceWith(7, 5);
  });

  it("does not write for a document that is not in the history", () => {
    const { result, unmount } = setUp(null);

    result.current(5);
    vi.advanceTimersByTime(SAVE_DELAY_MS);
    unmount();

    expect(savePosition).not.toHaveBeenCalled();
  });

  it("logs a failed save instead of throwing", async () => {
    const log = vi.spyOn(console, "error").mockImplementation(() => undefined);
    vi.mocked(savePosition).mockRejectedValue(new Error("disk full"));
    const { result } = setUp();

    result.current(5);
    await vi.advanceTimersByTimeAsync(SAVE_DELAY_MS);

    expect(log).toHaveBeenCalled();
  });
});
