import { useLayoutEffect, useRef } from "react";
import { projectGeometry } from "./recursiveSceneGeometry";
import type { LayoutTree } from "./recursiveSceneLayout";

/** Direct children carry data-recursive-block. Their React identity stays unchanged. */
export function useRecursiveSceneGeometry(tree: LayoutTree, enabled: boolean) {
  const ref = useRef<HTMLDivElement>(null);
  const latest = useRef(tree);
  latest.current = tree;
  const refresh = useRef<() => void>(() => {});
  useLayoutEffect(() => {
    const root = ref.current;
    if (!root || !enabled) return;
    let frame = 0;
    let disposed = false;
    const cards = () => Array.from(root.children).filter((el): el is HTMLElement => el instanceof HTMLElement && !!el.dataset.recursiveBlock);
    const update = () => {
      if (disposed) return;
      const elements = new Map(cards().map(el => [el.dataset.recursiveBlock!,el]));
      const width = root.clientWidth;
      if (width <= 0) return;
      const write = (el: HTMLElement, property: "width" | "left" | "top" | "height", value: number) => {
        const px = value + "px";
        if (el.style[property] !== px) el.style[property] = px;
      };
      const geometry = projectGeometry(latest.current,width,(id,w)=>{
        const el = elements.get(id);
        if (!el) return 0;
        write(el,"width",w);
        return el.getBoundingClientRect().height;
      });
      for (const [id,el] of elements) {
        const rect = geometry.blocks[id];
        if (!rect) continue;
        write(el,"left",rect.x);
        write(el,"top",rect.y);
      }
      write(root,"height",geometry.height);
    };
    const schedule = () => { cancelAnimationFrame(frame); frame=requestAnimationFrame(update); };
    const observer = new ResizeObserver(schedule);
    observer.observe(root);
    const observed = new Set<HTMLElement>();
    const syncCards = () => {
      const current = new Set(cards());
      for (const el of observed) if (!current.has(el)) { observer.unobserve(el); observed.delete(el); }
      for (const el of current) if (!observed.has(el)) { observer.observe(el); observed.add(el); }
    };
    syncCards();
    const mutations = new MutationObserver(() => { syncCards(); schedule(); });
    mutations.observe(root,{childList:true});
    refresh.current = update;
    update();
    return () => {
      disposed=true;
      refresh.current = () => {};
      cancelAnimationFrame(frame);
      observer.disconnect();
      mutations.disconnect();
      root.style.height="";
      cards().forEach(el=>{el.style.width="";el.style.left="";el.style.top="";});
    };
  },[enabled]);
  useLayoutEffect(() => { refresh.current(); }, [tree]);
  return ref;
}
