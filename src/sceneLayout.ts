import { fromRows, ids, move, reconcile, type LayoutTree, type LayoutNode, type Insertion } from "./recursiveSceneLayout.ts";

// Shared layout tree and dividers are persisted per scene; collapsed sections remain a local view preference.
export type SceneLayout = {
  tree: LayoutTree;
  dividers: Record<string, string>;
  dividerColors: Record<string, string>;
  collapsed: string[];
};
export type DropSide = Insertion;
export type LayoutGroup = { ids: string[] };

export function resolveLayout(groups: LayoutGroup[], previous?: SceneLayout): SceneLayout {
  const dividers = previous?.dividers ?? {};
  const available = [...groups.flatMap(group => group.ids), ...Object.keys(dividers)];
  const tree = previous ? previous.tree : fromRows(groups.flatMap(group => {
    const rows: string[][] = [];
    for (let i = 0; i < group.ids.length; i += 2) rows.push(group.ids.slice(i, i + 2));
    return rows;
  }));
  return {
    tree: reconcile(tree, available),
    dividers,
    dividerColors: Object.fromEntries(Object.entries(previous?.dividerColors ?? {}).filter(([id]) => Object.hasOwn(dividers, id))),
    collapsed: (previous?.collapsed ?? []).filter(id => Object.hasOwn(dividers, id)),
  };
}

export function moveBlock(layout: SceneLayout, id: string, target: string, side: DropSide, scope: "local" | "row" = "local"): SceneLayout {
  const tree = move(layout.tree, id, target, side, scope, new Set(Object.keys(layout.dividers)));
  return tree === layout.tree ? layout : { ...layout, tree };
}

export function addDivider(layout: SceneLayout, id: string, label = "Nova seção"): SceneLayout {
  if (!id.startsWith("divider:") || ids(layout.tree).includes(id)) return layout;
  const dividers = { ...layout.dividers, [id]: label };
  return { ...layout, dividers, tree: reconcile(layout.tree, [...ids(layout.tree), id]) };
}

export function removeDivider(layout: SceneLayout, id: string): SceneLayout {
  if (!Object.hasOwn(layout.dividers, id)) return layout;
  const dividers = { ...layout.dividers };
  delete dividers[id];
  const dividerColors = { ...layout.dividerColors };
  delete dividerColors[id];
  return {
    ...layout, dividers, dividerColors,
    tree: reconcile(layout.tree, ids(layout.tree).filter(key => key !== id)),
    collapsed: layout.collapsed.filter(key => key !== id),
  };
}

export function toggleDivider(layout: SceneLayout, id: string): SceneLayout {
  if (!Object.hasOwn(layout.dividers, id)) return layout;
  return { ...layout, collapsed: layout.collapsed.includes(id) ? layout.collapsed.filter(key => key !== id) : [...layout.collapsed, id] };
}

/** A divider owns subsequent siblings in its vertical stack, including nested sections. */
export function sectionMembers(layout: SceneLayout): Map<string, string[]> {
  const members = new Map<string, string[]>();
  function visit(node: LayoutNode) {
    if (node.kind === "leaf") {
      if (Object.hasOwn(layout.dividers, node.id) && !members.has(node.id)) members.set(node.id, []);
      return;
    }
    let current: string[] | undefined;
    for (const child of node.children) {
      if (node.kind === "vertical" && child.kind === "leaf" && Object.hasOwn(layout.dividers, child.id)) {
        current = [];
        members.set(child.id, current);
      } else {
        current?.push(...ids(child));
        visit(child);
      }
    }
  }
  if (layout.tree) visit(layout.tree);
  return members;
}

export function collapsedMembers(layout: SceneLayout): Set<string> {
  const members = sectionMembers(layout);
  return new Set(layout.collapsed.flatMap(id => members.get(id) ?? []));
}

export type LayoutHistory = { past: SceneLayout[]; present: SceneLayout; future: SceneLayout[] };
export function beginLayout(present: SceneLayout): LayoutHistory {
  return { past: [], present, future: [] };
}
export function recordLayout(history: LayoutHistory, present: SceneLayout): LayoutHistory {
  if (JSON.stringify(history.present) === JSON.stringify(present)) return history;
  return { past: [...history.past, history.present].slice(-50), present, future: [] };
}
export function undoLayout(history: LayoutHistory): LayoutHistory {
  if (!history.past.length) return history;
  return { past: history.past.slice(0, -1), present: history.past.at(-1)!, future: [history.present, ...history.future] };
}
export function redoLayout(history: LayoutHistory): LayoutHistory {
  if (!history.future.length) return history;
  return { past: [...history.past, history.present], present: history.future[0], future: history.future.slice(1) };
}
