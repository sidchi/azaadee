import { describe, expect, it } from "vitest";
import { actionFor } from "./shortcuts";

const key = (name: string, extra: Partial<Parameters<typeof actionFor>[0]> = {}) =>
  actionFor({ key: name, ctrlKey: false, metaKey: false, altKey: false, target: null, ...extra });

describe("actionFor", () => {
  it.each([
    ["ArrowLeft", { type: "page", delta: -1 }],
    ["PageUp", { type: "page", delta: -1 }],
    ["ArrowRight", { type: "page", delta: 1 }],
    ["PageDown", { type: "page", delta: 1 }],
    ["Home", { type: "first" }],
    ["End", { type: "last" }],
    ["+", { type: "zoom", direction: 1 }],
    ["=", { type: "zoom", direction: 1 }],
    ["-", { type: "zoom", direction: -1 }],
    ["0", { type: "mode", mode: "actual" }],
    ["w", { type: "mode", mode: "fit-width" }],
    ["p", { type: "mode", mode: "fit-page" }],
    ["a", { type: "mode", mode: "auto" }],
    ["t", { type: "thumbnails" }],
    ["o", { type: "outline" }],
    ["/", { type: "search" }],
    ["b", { type: "bookmark" }],
    ["h", { type: "highlight" }],
    ["m", { type: "marks" }],
    ["Escape", { type: "escape" }],
  ])("maps %s", (name, action) => {
    expect(key(name)).toEqual(action);
  });

  it("leaves other keys alone, including the arrows that scroll", () => {
    for (const name of ["ArrowUp", "ArrowDown", " ", "Enter", "x"]) {
      expect(key(name)).toBeNull();
    }
  });

  it("opens search on Ctrl+F or Cmd+F, in either case", () => {
    expect(key("f", { ctrlKey: true })).toEqual({ type: "search" });
    expect(key("F", { metaKey: true })).toEqual({ type: "search" });
    expect(key("f")).toBeNull();
    expect(key("f", { ctrlKey: true, altKey: true })).toBeNull();
  });

  it("accepts Ctrl or Cmd for zoom and search only", () => {
    expect(key("+", { ctrlKey: true })).toEqual({ type: "zoom", direction: 1 });
    expect(key("-", { metaKey: true })).toEqual({ type: "zoom", direction: -1 });
    expect(key("0", { ctrlKey: true })).toEqual({ type: "mode", mode: "actual" });
    expect(key("ArrowRight", { ctrlKey: true })).toBeNull();
    expect(key("p", { ctrlKey: true })).toBeNull();
    expect(key("t", { metaKey: true })).toBeNull();
  });

  it("ignores Alt combinations, which belong to the system", () => {
    expect(key("ArrowLeft", { altKey: true })).toBeNull();
  });

  it("leaves keys to form controls, which are being typed into", () => {
    expect(key("t", { target: document.createElement("input") })).toBeNull();
    expect(key("w", { target: document.createElement("select") })).toBeNull();
    expect(key("-", { target: document.createElement("input") })).toBeNull();
    expect(key("t", { target: document.createElement("button") })).toEqual({ type: "thumbnails" });
  });
});
