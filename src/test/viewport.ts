/**
 * jsdom does no layout: every element is 0 × 0 and scrolling does nothing. These stand-ins give chosen
 * scroll containers (found by class name) a size, and make `scrollTop` behave as in a browser, including
 * sending a `scroll` event afterwards.
 */
type Sizes = Record<string, { width: number; height: number }>;

const positions = new WeakMap<Element, number>();

export function stubViewport(sizes: Sizes): () => void {
  const sizeOf = (element: Element) =>
    Object.entries(sizes).find(([name]) => element.classList.contains(name))?.[1];
  const original = {
    clientWidth: Object.getOwnPropertyDescriptor(Element.prototype, "clientWidth"),
    clientHeight: Object.getOwnPropertyDescriptor(Element.prototype, "clientHeight"),
    scrollTop: Object.getOwnPropertyDescriptor(Element.prototype, "scrollTop"),
  };

  Object.defineProperty(Element.prototype, "clientWidth", {
    configurable: true,
    get(this: Element) {
      return sizeOf(this)?.width ?? 0;
    },
  });
  Object.defineProperty(Element.prototype, "clientHeight", {
    configurable: true,
    get(this: Element) {
      return sizeOf(this)?.height ?? 0;
    },
  });
  Object.defineProperty(Element.prototype, "scrollTop", {
    configurable: true,
    get(this: Element) {
      return positions.get(this) ?? 0;
    },
    set(this: Element, value: number) {
      positions.set(this, Math.max(0, value));
      queueMicrotask(() => {
        this.dispatchEvent(new Event("scroll"));
      });
    },
  });

  return () => {
    for (const [name, descriptor] of Object.entries(original)) {
      if (descriptor) {
        Object.defineProperty(Element.prototype, name, descriptor);
      }
    }
  };
}
