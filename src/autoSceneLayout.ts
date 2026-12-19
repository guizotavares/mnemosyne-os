import { leaf, type LayoutNode } from "./recursiveSceneLayout.ts";
import type { SceneLayout } from "./sceneLayout.ts";

export type AutoCard = { id: string; kind: string; label: string; height: number; width: number; minWidth: number };
const GAP = 14;
const affinity = [
  { label: "Netrunning", kinds: ["net", "hack"] },
  { label: "Informações e objetivos", kinds: ["image", "objective", "text", "counter"] },
  { label: "Personagens", kinds: ["enemy", "npc", "companion"] },
  { label: "Perseguições", kinds: ["chase"] },
];
const stack = (children: LayoutNode[]): LayoutNode => children.length === 1 ? children[0] : { kind: "vertical", children };

/** Largest-first balanced columns, evaluated at each feasible column count.
 * Dividers remain root leaves so section membership and collapse work unchanged.
 */
export function autoSceneLayout(cards: readonly AutoCard[], width: number, dividerId: (label: string) => string): SceneLayout {
  const dividers: Record<string,string> = {};
  const rows: LayoutNode[] = [];
  const groups = new Map<string, AutoCard[]>();
  for (const card of cards) {
    const group = groups.get(card.kind) ?? [];
    group.push(card);
    groups.set(card.kind, group);
  }
  function pack(items: AutoCard[]) {
    // Wide cards split the packing into independent bands.
    let pending: AutoCard[] = [];
    function flush() {
      if (!pending.length) return;
      let best: LayoutNode | undefined;
      let bestScore = Infinity;
      for (let count = 1; count <= Math.min(3, pending.length); count++) {
        const w = (width - GAP * (count - 1)) / count;
        if (count > 1 && pending.some(c => w < c.minWidth)) continue;
        const columns: LayoutNode[][] = Array.from({length:count}, () => []);
        const heights = Array<number>(count).fill(0);
        const estimate = (c: AutoCard) => Math.max(48, c.height * Math.max(.65, Math.sqrt(c.width / Math.max(1,w))));
        for (const card of [...pending].sort((a,b) => estimate(b)-estimate(a))) {
          const index = heights.indexOf(Math.min(...heights));
          heights[index] += estimate(card) + (columns[index].length ? GAP : 0);
          columns[index].push(leaf(card.id));
        }
        const score = Math.max(...heights) + (Math.max(...heights)*count-heights.reduce((a,b)=>a+b,0))*.12;
        if (score < bestScore) {
          bestScore = score;
          const children = columns.filter(c=>c.length).map(stack);
          best = children.length === 1 ? children[0] : {kind:"horizontal",children};
        }
      }
      if (best) rows.push(best);
      pending = [];
    }
    for (const card of items) {
      if (card.minWidth > (width-GAP)/2) { flush(); rows.push(leaf(card.id)); }
      else pending.push(card);
    }
    flush();
  }
  // Exact types retain priority. Related types share a section when present.
  const sections: { label: string; items: AutoCard[] }[] = [];
  const singles: AutoCard[] = [];
  const remaining = new Map(groups);
  for (const family of affinity) {
    const related = family.kinds.flatMap(kind => {
      const items = remaining.get(kind) ?? [];
      remaining.delete(kind);
      return items;
    });
    if (related.length === 1) singles.push(related[0]);
    else if (related.length > 1) sections.push({
      label: new Set(related.map(c=>c.kind)).size === 1 ? related[0].label : family.label,
      items: related,
    });
  }
  for (const items of remaining.values()) {
    if (items.length === 1) singles.push(items[0]);
    else sections.push({label:items[0].label,items});
  }
  pack(singles);
  for (const section of sections) {
    const id = dividerId(section.label);
    dividers[id] = section.label;
    rows.push(leaf(id));
    // Preserve same-kind clusters before mixing the remaining singletons.
    const byKind = new Map<string,AutoCard[]>();
    for (const card of section.items) {
      const items = byKind.get(card.kind) ?? [];
      items.push(card);
      byKind.set(card.kind,items);
    }
    const leftovers: AutoCard[] = [];
    for (const items of byKind.values()) {
      if (items.length > 1) pack(items);
      else leftovers.push(items[0]);
    }
    pack(leftovers);
  }
  return {tree: rows.length ? stack(rows) : null, dividers, dividerColors:{}, collapsed:[]};
}
