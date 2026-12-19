import { useEffect } from "react";
import { resumeAuthentication } from "./api";
import type { Store } from "./useSheets";

// One wake-up can emit visibilitychange, pageshow, online and focus together.
// Consumers keep their own Realtime channels and explicit manual resync event.
export function useAppLifecycle() {
  useEffect(() => {
    let timer = 0;
    let live = true;
    let generation = 0;
    function resume() {
      clearTimeout(timer);
      if (document.hidden || !navigator.onLine) return;
      const v = ++generation;
      const recover = async (delay: number) => {
        if (!live || v !== generation || document.hidden || !navigator.onLine) return;
        const ready = await resumeAuthentication();
        if (!live || v !== generation || document.hidden || !navigator.onLine) return;
        if (ready) {
          window.dispatchEvent(new Event("mn-sync"));
        } else {
          timer = window.setTimeout(() => void recover(Math.min(delay * 2, 15000)), delay);
        }
      };
      timer = window.setTimeout(() => void recover(1000), 100);
    }
    const signals = ["pageshow", "online", "focus"];
    signals.forEach((k) => window.addEventListener(k, resume));
    document.addEventListener("visibilitychange", resume);
    return () => {
      live = false;
      clearTimeout(timer);
      signals.forEach((k) => window.removeEventListener(k, resume));
      document.removeEventListener("visibilitychange", resume);
    };
  }, []);
}

// Coordinate reload and sign-out across panels without storing any private content.
export function usePending(store: Store, label: string, active: boolean) {
  useEffect(() => {
    if (!active) return;
    const id = Symbol();
    store.inProgress.set(id, label);
    store.render();
    return () => {
      store.inProgress.delete(id);
      store.render();
    };
  }, [store, label, active]);
}

export function useKeyboardViewport() {
  useEffect(() => {
    const viewport = window.visualViewport;
    if (!viewport) return;
    const root = document.documentElement;
    let frame = 0;
    function clear() {
      root.style.removeProperty("--visible-height");
      root.style.removeProperty("--visible-top");
      delete root.dataset.keyboard;
    }
    const measure = () => {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(() => {
        const input = document.activeElement;
        if (
          !input?.matches("input,textarea,select,[contenteditable=true]") ||
          viewport.scale !== 1 || window.innerHeight - viewport.height < 100
        ) {
          clear();
          return;
        }
        root.dataset.keyboard = "true";
        root.style.setProperty("--visible-height", viewport.height + "px");
        root.style.setProperty("--visible-top", viewport.offsetTop + "px");
        const rect = input.getBoundingClientRect();
        if (
          rect.bottom > viewport.offsetTop + viewport.height ||
          rect.top < viewport.offsetTop
        ) {
          input.scrollIntoView({ block: "nearest" });
        }
      });
    };
    viewport.addEventListener("resize", measure);
    viewport.addEventListener("scroll", measure);
    document.addEventListener("focusin", measure);
    document.addEventListener("focusout", measure);
    return () => {
      cancelAnimationFrame(frame);
      viewport.removeEventListener("resize", measure);
      viewport.removeEventListener("scroll", measure);
      document.removeEventListener("focusin", measure);
      document.removeEventListener("focusout", measure);
      clear();
    };
  }, []);
}
