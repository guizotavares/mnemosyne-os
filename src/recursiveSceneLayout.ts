export type LayoutNode = { kind: "leaf"; id: string } | { kind: "horizontal" | "vertical"; children: LayoutNode[] };
export type LayoutTree = LayoutNode | null;
export type Insertion = "left" | "right" | "above" | "below";
export const leaf = (id: string): LayoutNode => ({ kind: "leaf", id });
export function ids(tree: LayoutTree): string[] {
  return !tree ? [] : tree.kind === "leaf" ? [tree.id] : tree.children.flatMap(ids);
}
function split(kind: "horizontal" | "vertical", children: LayoutTree[]): LayoutTree {
  const nodes = children.filter((n): n is LayoutNode => n !== null);
  if (kind === "vertical") {
    const flat = nodes.flatMap(n => n.kind === "vertical" ? n.children : [n]);
    return flat.length === 0 ? null : flat.length === 1 ? flat[0] : { kind, children: flat };
  }
  // Collapse same-axis subdivisions only when the result fits the three-column limit.
  const flat = nodes.flatMap(n => n.kind === "horizontal" ? n.children : [n]);
  const normalized = flat.length <= 3 ? flat : nodes;
  return normalized.length === 0 ? null : normalized.length === 1 ? normalized[0] : { kind, children: normalized };
}
export function fromRows(rows: readonly (readonly string[])[]): LayoutTree {
  const seen = new Set<string>();
  return split("vertical", rows.flatMap(row => {
    const unique = row.filter(id => !seen.has(id) && !!seen.add(id));
    const chunks: LayoutTree[] = [];
    for (let i = 0; i < unique.length; i += 3) chunks.push(split("horizontal", unique.slice(i, i+3).map(leaf)));
    return chunks;
  }));
}
function remove(tree: LayoutTree, id: string): LayoutTree {
  if (!tree) return null;
  if (tree.kind === "leaf") return tree.id === id ? null : tree;
  return split(tree.kind, tree.children.map(n => remove(n,id)));
}
export function reconcile(tree: LayoutTree, available: readonly string[]): LayoutTree {
  const remaining = new Set(available);
  function visit(n: LayoutTree): LayoutTree {
    if (!n) return null;
    if (n.kind === "leaf") return remaining.delete(n.id) ? n : null;
    return split(n.kind, n.children.map(visit));
  }
  return split("vertical", [visit(tree), ...Array.from(remaining, leaf)]);
}
export function move(tree: LayoutTree, id: string, target: string, side: Insertion, scope: "local" | "row" = "local", dividers: ReadonlySet<string> = new Set()): LayoutTree {
  const all = ids(tree);
  if (!tree || id === target || !all.includes(id) || !all.includes(target)) return tree;
  const horizontal = side === "left" || side === "right";
  if (horizontal && (dividers.has(id) || dividers.has(target))) return tree;
  if (dividers.has(id) || dividers.has(target)) scope = "row";
  const rest = remove(tree,id);
  const before = side === "left" || side === "above";
  const axis = horizontal ? "horizontal" : "vertical";
  const pair = (n: LayoutNode) => split(axis, before ? [leaf(id),n] : [n,leaf(id)])!;
  function insert(n: LayoutNode): LayoutNode {
    if (n.kind === "leaf") return n.id === target ? pair(n) : n;
    const index = n.children.findIndex(c => ids(c).includes(target));
    if (index < 0) return n;
    if (n.kind === axis && n.children[index].kind === "leaf" && (axis === "vertical" || n.children.length < 3)) {
      const children = [...n.children];
      children.splice(index + (before ? 0 : 1),0,leaf(id));
      return split(axis,children)!;
    }
    return split(n.kind,n.children.map((c,i)=>i===index?insert(c):c))!;
  }
  if (!rest) return tree;
  if (scope === "row" && !horizontal) {
    const rows = rest.kind === "vertical" ? [...rest.children] : [rest];
    const index = rows.findIndex(n=>ids(n).includes(target));
    rows.splice(index+(before?0:1),0,leaf(id));
    return split("vertical",rows);
  }
  return insert(rest);
}
