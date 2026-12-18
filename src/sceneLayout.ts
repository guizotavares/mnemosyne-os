// Presentation-only configuration. Never mix this with published module state.
export type Columns = 1 | 2 | 3;
export type LayoutGroup = { kind: string; ids: string[]; wide: boolean };
type GroupLayout = { span: Columns; order: string[]; widths: Record<string, Columns>; rows?: string[][] };
export type SceneLayout = {
  columns: Columns;
  order: string[];
  groups: Record<string, GroupLayout>;
  rows?: string[][];
  blockRows?: string[][];
  dividers?: Record<string, string>;
};

export function orderedIds(ids: readonly string[], preferred: readonly string[] = []): string[] {
  const available = new Set(ids);
  return [...new Set([...preferred.filter(id => available.has(id)), ...ids])];
}

export function moveId(order: string[], id: string, target: string): string[] {
  const from = order.indexOf(id), to = order.indexOf(target);
  if (from < 0 || to < 0 || from === to) return order;
  const next = [...order];
  next.splice(from, 1);
  next.splice(to, 0, id);
  return next;
}

export function clampSpan(span: Columns, columns: Columns): Columns {
  return Math.min(span, columns) as Columns;
}

// Reconcile using stable identities, not names, positions or live resource values.
// Include stowed modules so restoring one returns it to its original position.
export function resolveLayout(groups: LayoutGroup[], previous?: SceneLayout): SceneLayout {
  return {
    columns: previous?.columns ?? 2,
    dividers: previous?.dividers ?? {},
    blockRows: reconcileRows([...groups.flatMap(group => group.ids), ...Object.keys(previous?.dividers ?? {})], previous?.blockRows ?? groups.flatMap(group => {
      const rows: string[][] = [];
      for (let i = 0; i < group.ids.length; i += 2) rows.push(group.ids.slice(i, i + 2));
      return rows;
    })),
    rows: reconcileRows(groups.map(group => group.kind), previous?.rows),
    order: orderedIds(groups.map(group => group.kind), previous?.order),
    groups: Object.fromEntries(groups.map(group => {
      const old = previous?.groups[group.kind];
      return [group.kind, {
        span: old?.span ?? (group.ids.length > 1 || groups.length === 1 ? 2 : 1),
        order: orderedIds(group.ids, old?.order),
        rows: reconcileRows(group.ids, old?.rows),
        widths: Object.fromEntries(group.ids.map(id => [id, old?.widths[id] ?? 1])),
      }];
    })),
  };
}

export function familySpan(layout: SceneLayout, group: LayoutGroup): Columns {
  return group.wide ? layout.columns : clampSpan(layout.groups[group.kind].span, layout.columns);
}

export function cardSpan(layout: SceneLayout, group: LayoutGroup, id: string): Columns {
  if (group.wide) return 1;
  const span = familySpan(layout, group);
  return group.ids.length === 1 ? span : clampSpan(layout.groups[group.kind].widths[id], span);
}

export function updateGroup(layout: SceneLayout, kind: string, patch: Partial<GroupLayout>): SceneLayout {
  return { ...layout, groups: { ...layout.groups, [kind]: { ...layout.groups[kind], ...patch } } };
}

export type DropSide = "left" | "right" | "above" | "below";

export function moveBetweenRows(rows: string[][], id: string, target: string, side: DropSide): string[][] {
  if (id === target || !rows.some(row => row.includes(id)) || !rows.some(row => row.includes(target))) return rows;
  const next = rows.map(row => row.filter(key => key !== id)).filter(row => row.length);
  const index = next.findIndex(row => row.includes(target));
  const row = next[index];
  if (side === "above" || side === "below") next.splice(index + (side === "below" ? 1 : 0), 0, [id]);
  else {
    if (row.length >= 3) return rows;
    row.splice(row.indexOf(target) + (side === "right" ? 1 : 0), 0, id);
  }
  return next;
}

export function reconcileRows(ids: string[], rows?: string[][]): string[][] {
  const remaining = new Set(ids);
  const result = (rows ?? []).map(row => row.filter(id => remaining.delete(id))).filter(row => row.length);
  for (const id of remaining) result.push([id]);
  return result;
}

export function moveBlock(layout: SceneLayout, id: string, target: string, side: DropSide): SceneLayout {
  const dividers = layout.dividers ?? {};
  const rows = layout.blockRows ?? [];
  const lateral = side === "left" || side === "right";
  if (lateral && (id in dividers || target in dividers)) return layout;
  return { ...layout, blockRows: moveBetweenRows(rows, id, target, side) };
}
