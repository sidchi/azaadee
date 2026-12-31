export type ReaderAction =
  | { type: "page"; delta: -1 | 1 }
  | { type: "first" }
  | { type: "last" }
  | { type: "zoom"; direction: -1 | 1 }
  | { type: "mode"; mode: "auto" | "actual" | "fit-width" | "fit-page" }
  | { type: "thumbnails" }
  | { type: "outline" }
  | { type: "search" }
  | { type: "bookmark" }
  | { type: "highlight" }
  | { type: "marks" }
  | { type: "escape" };

interface KeyLike {
  key: string;
  ctrlKey: boolean;
  metaKey: boolean;
  altKey: boolean;
  target: EventTarget | null;
}

/** Keys that mean something to a form control, so that the reader must leave them alone. */
function typingInto(target: EventTarget | null): boolean {
  return (
    target instanceof HTMLInputElement ||
    target instanceof HTMLSelectElement ||
    target instanceof HTMLTextAreaElement
  );
}

/**
 * What a key press asks of the reader, if anything. The README lists these keys; keep the two together.
 * Ctrl or Cmd is accepted only for zoom, which is how browsers and other readers spell it.
 */
export function actionFor(event: KeyLike): ReaderAction | null {
  if (event.altKey || typingInto(event.target)) {
    return null;
  }
  const modified = event.ctrlKey || event.metaKey;
  if (modified && event.key.toLowerCase() === "f") {
    return { type: "search" };
  }
  switch (event.key) {
    case "+":
    case "=":
      return { type: "zoom", direction: 1 };
    case "-":
    case "_":
      return { type: "zoom", direction: -1 };
    case "0":
      return { type: "mode", mode: "actual" };
  }
  if (modified) {
    return null;
  }
  switch (event.key) {
    case "ArrowLeft":
    case "PageUp":
      return { type: "page", delta: -1 };
    case "ArrowRight":
    case "PageDown":
      return { type: "page", delta: 1 };
    case "Home":
      return { type: "first" };
    case "End":
      return { type: "last" };
    case "w":
      return { type: "mode", mode: "fit-width" };
    case "p":
      return { type: "mode", mode: "fit-page" };
    case "a":
      return { type: "mode", mode: "auto" };
    case "t":
      return { type: "thumbnails" };
    case "o":
      return { type: "outline" };
    case "b":
      return { type: "bookmark" };
    case "h":
      return { type: "highlight" };
    case "m":
      return { type: "marks" };
    case "/":
      return { type: "search" };
    case "Escape":
      return { type: "escape" };
    default:
      return null;
  }
}
