import type { LayoutTree } from "./recursiveSceneLayout.ts";
export type StoredLayout = { version: 1; tree: LayoutTree; dividers: Record<string,string>; dividerColors: Record<string,string>; collapsed: string[] };
export function decodeLayout(value: unknown): StoredLayout | undefined {
  if (!value || typeof value !== "object") return;
  const data = value as Record<string,unknown>;
  if (data.version !== 1 || !data.dividers || typeof data.dividers !== "object" || Array.isArray(data.dividers)) return;
  const seen = new Set<string>();
  let count = 0;
  function valid(node: unknown, depth: number): boolean {
    if (!node || typeof node !== "object" || depth > 64 || ++count > 10000) return false;
    const n = node as Record<string,unknown>;
    if (n.kind === "leaf") {
      if (typeof n.id !== "string" || !n.id || seen.has(n.id)) return false;
      seen.add(n.id); return true;
    }
    return (n.kind === "vertical" || n.kind === "horizontal") && Array.isArray(n.children) && n.children.length >= 2 && (n.kind !== "horizontal" || n.children.length <= 3) && n.children.every(c=>valid(c,depth+1));
  }
  if (data.tree !== null && !valid(data.tree,0)) return;
  const entries = Object.entries(data.dividers);
  if (entries.some(([id,label])=>!id.startsWith("divider:") || typeof label !== "string" || !seen.has(id))) return;
  const dividerIds = new Set(entries.map(([id])=>id));
  const tree = data.tree as LayoutTree;
  const rows = tree?.kind === "vertical" ? tree.children : tree ? [tree] : [];
  const top = new Set(rows.filter(n=>n.kind==="leaf").map(n=>n.kind==="leaf"?n.id:""));
  if ([...dividerIds].some(id=>!top.has(id))) return;
  // Earlier shared and local layouts have no divider colors.
  const rawColors = data.dividerColors ?? {};
  if (!rawColors || typeof rawColors !== "object" || Array.isArray(rawColors)) return;
  const colors = Object.entries(rawColors);
  if (colors.some(([id, color]) => !dividerIds.has(id) || typeof color !== "string" || !/^#[0-9a-f]{6}$/i.test(color))) return;
  // Older v1 layouts did not store the collapsed state.
  const collapsed = data.collapsed ?? [];
  if (!Array.isArray(collapsed) || collapsed.some(id => typeof id !== "string" || !dividerIds.has(id))) return;
  return {version:1,tree,dividers:Object.fromEntries(entries) as Record<string,string>,dividerColors:Object.fromEntries(colors) as Record<string,string>,collapsed:[...new Set(collapsed)]};
}
