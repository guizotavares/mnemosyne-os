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
    let portrait: HTMLElement | null = null;
    let cleared: HTMLElement | undefined;
    let geometry: string | undefined;

    function clearField() {
      cleared?.removeAttribute("data-portrait-clear");
      cleared = undefined;
    }

    function fit(contentChanged = false) {
      if (!profile) return;
      const nextPortrait = profile.querySelector<HTMLElement>(":scope > .seal");
      if (nextPortrait !== portrait) {
        if (portrait) observer.unobserve(portrait);
        portrait = nextPortrait;
        if (portrait) observer.observe(portrait);
        geometry = undefined;
      }
      const box = portrait?.getBoundingClientRect();
      const flowing = !!portrait && getComputedStyle(profile).display === "flow-root" &&
        getComputedStyle(portrait).float !== "none";
      const nextGeometry = flowing
        ? [profile.getBoundingClientRect().width, box?.width, box?.height].join(":")
        : "no-float";
      if (!contentChanged && nextGeometry === geometry) return;
      geometry = nextGeometry;

      // Measure natural flow only after a real geometry or content change.
      clearField();
      if (!flowing || !box) return;
      const edge = box.right;
      const entries = Array.from(profile.querySelectorAll<HTMLElement>(
        ":scope > :is(.ally-relations,.scene-character-details) > div",
      ));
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
          cleared = field;
          break; // Following fields already start below the portrait.
        }
      }
    }

    // ResizeObserver runs before paint; no debounce or extra animation frame.
    // Profile height may change when a field clears, so only use inline size
    // and portrait dimensions to deduplicate resize notifications.
    const observer = new ResizeObserver(() => fit());
    observer.observe(profile);
    const content = new MutationObserver(() => fit(true));
    content.observe(profile, { childList: true, characterData: true, subtree: true });
    const fontsChanged = () => fit(true);
    document.fonts?.addEventListener("loadingdone", fontsChanged);
    fit();
    return () => {
      observer.disconnect();
      content.disconnect();
      document.fonts?.removeEventListener("loadingdone", fontsChanged);
      clearField();
    };
  }, [enabled]);
  return ref;
}
