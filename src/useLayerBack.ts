import { useEffect, useRef } from "react";

// Only UI layers participate in history. A browser Back gesture never submits a form.
export function useLayerBack(open: boolean, close: () => void) {
  const latest = useRef(close);
  latest.current = close;
  useEffect(() => {
    if (!open || !matchMedia("(max-width:900px), (pointer:coarse)").matches) {
      return;
    }
    const layer = crypto.randomUUID();
    const previous = history.state;
    history.pushState({ ...previous, mnLayer: layer }, "");
    const onBack = () => {
      if (history.state?.mnLayer === previous?.mnLayer) latest.current();
    };
    window.addEventListener("popstate", onBack);
    return () => {
      window.removeEventListener("popstate", onBack);
      if (history.state?.mnLayer === layer) history.back();
    };
  }, [open]);
}
