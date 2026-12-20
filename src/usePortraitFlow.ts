import { useLayoutEffect, useRef } from "react";

// Keep each narrative label with its first visible line, without cutting rich text
// or preventing subsequent lines from flowing below the portrait.
function textEdges(element: Element, firstOnly = false) {
  const walker = document.createTreeWalker(element, NodeFilter.SHOW_TEXT);
  const range = document.createRange();
  let first: DOMRect | undefined;
  let last: DOMRect | undefined;
  while (walker.nextNode()) {
    const node = walker.currentNode as Text;
    const start = node.data.search(/\S/);
    if (start < 0) continue;
    const end = node.data.trimEnd().length;
    range.setStart(node, start);
    range.setEnd(node, start + 1);
    const startRect = range.getBoundingClientRect();
    if (startRect.height > 0) {
      first ??= startRect;
      if (firstOnly) break;
    }
    range.setStart(node, end - 1);
    range.setEnd(node, end);
    const endRect = range.getBoundingClientRect();
    if (endRect.height > 0) last = endRect;
  }
  return { first, last };
}

export function usePortraitFlow(enabled: boolean) {
  const ref = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const profile = ref.current;
    if (!enabled || !profile) return;
    const fields = () => Array.from(profile.querySelectorAll<HTMLElement>(
      ":scope > :is(.ally-relations,.scene-character-details) > div",
    ));
    function fit() {
      if (!profile) return;
      const entries = fields();
      for (const field of entries) field.removeAttribute("data-portrait-clear");
      const portrait = profile.querySelector<HTMLElement>(":scope > .seal");
      if (!portrait || getComputedStyle(profile).display !== "flow-root" ||
          getComputedStyle(portrait).float === "none") return;
      const edge = portrait.getBoundingClientRect().right;
      for (const field of entries) {
        const heading = field.querySelector(":scope > small");
        const body = field.querySelector(":scope > .rich-text-view");
        if (!heading || !body) continue;
        const label = textEdges(heading);
        const description = textEdges(body, true).first;
        if (label.first && label.last && description &&
            label.first.left >= edge - 1 &&
            (label.last.left < edge - 1 || description.left < edge - 1)) {
          field.setAttribute("data-portrait-clear", "");
          break; // Following fields already start below the portrait.
        }
      }
    }
    fit();
    let width = profile.getBoundingClientRect().width;
    const observer = new ResizeObserver(() => {
      const next = profile.getBoundingClientRect().width;
      if (next === width) return; // Clearing changes height, not the inline size.
      width = next;
      fit();
    });
    observer.observe(profile);
    document.fonts?.addEventListener("loadingdone", fit);
    return () => {
      observer.disconnect();
      document.fonts?.removeEventListener("loadingdone", fit);
    };
  }); // Refit when React changes any of the narrative fields.
  return ref;
}
