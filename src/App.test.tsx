import { clearMocks, mockIPC, mockWindows } from "@tauri-apps/api/mocks";
import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { App } from "./App";

/** Makes the UI believe it runs inside Tauri, with `handler` standing in for the Rust commands. */
function insideTauri(handler: (command: string) => unknown) {
  vi.stubGlobal("isTauri", true);
  mockWindows("main");
  // The event system is mocked separately, so `handler` only sees the app's own commands.
  mockIPC(handler, { shouldMockEvents: true });
}

afterEach(async () => {
  // Unmount, and let the app stop listening, while the mocked event system still exists.
  cleanup();
  await new Promise((resolve) => setTimeout(resolve));
  clearMocks();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe("App", () => {
  it("states what the reader promises", () => {
    render(<App />);

    expect(screen.getByRole("heading", { level: 1 })).toHaveTextContent("Azaadee");
    expect(screen.getByText("No ads")).toBeInTheDocument();
    expect(screen.getByText("Your documents stay on your device")).toBeInTheDocument();
  });

  it("shows the version reported by the Rust side", async () => {
    insideTauri((command) =>
      command === "app_info" ? { name: "Azaadee", version: "9.9.9", os: "linux" } : undefined,
    );

    render(<App />);

    expect(await screen.findByRole("contentinfo")).toHaveTextContent("Azaadee 9.9.9 · linux");
  });

  it("has no version line in a plain browser", () => {
    render(<App />);

    expect(screen.queryByRole("contentinfo")).not.toBeInTheDocument();
  });

  it("stays usable when the version cannot be read", async () => {
    const log = vi.spyOn(console, "error").mockImplementation(() => undefined);
    insideTauri(() => {
      throw new Error("no such command");
    });

    render(<App />);

    await vi.waitFor(() => {
      expect(log).toHaveBeenCalled();
    });
    expect(screen.getByRole("heading", { level: 1 })).toBeInTheDocument();
    expect(screen.queryByRole("contentinfo")).not.toBeInTheDocument();
  });
});
