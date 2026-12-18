import type { DropSide } from "./sceneLayout.ts";

export type Box = { left: number; top: number; right: number; bottom: number };
export type Zone = { key: string; rect: Box; row: string };
export type SceneDrop = { kind: "insert"; key: string; side: DropSide; scope: "local" | "row" }
  | { kind: "dock" } | { kind: "restore" };
export type Match = { drop: SceneDrop; rect: Box; score: number };
const inside = (x: number, y: number, r: Box, pad = 0) =>
  x >= r.left - pad && x <= r.right + pad && y >= r.top - pad && y <= r.bottom + pad;
const same = (a: SceneDrop, b: SceneDrop) => a.kind === "insert" && b.kind === "insert"
  ? a.key === b.key && a.side === b.side && a.scope === b.scope : a.kind === b.kind;

/** Target and marker share the exact same geometry, including complete root rows. */
export function sceneDragTarget({ id, fromDock, x, y, board, dock, zones, previous }: {
  id: string; fromDock: boolean; x: number; y: number; board: Box; dock?: Box;
  zones: Zone[]; previous?: SceneDrop;
}): Match | undefined {
  const divider = id.startsWith("divider:");
  if (!fromDock && !divider && dock && inside(x, y, dock)) return { drop: { kind: "dock" }, rect: dock, score: 0 };
  if (!inside(x, y, board, 32)) return;
  const options: Match[] = [];
  const add = (key: string, side: DropSide, scope: "local" | "row", rect: Box, score: number) =>
    options.push({ drop: { kind: "insert", key, side, scope }, rect, score });
  const rows = new Map<string, { rect: Box; target?: string }>();
  for (const zone of zones) {
    const { key, rect: r, row } = zone;
    const current = rows.get(row);
    rows.set(row, {
      rect: { left: board.left, right: board.right, top: Math.min(r.top, current?.rect.top ?? r.top), bottom: Math.max(r.bottom, current?.rect.bottom ?? r.bottom) },
      target: current?.target ?? (key === id ? undefined : key),
    });
    if (key === id) continue;
    const inY = y >= r.top - 12 && y <= r.bottom + 12;
    const inX = x >= r.left - 12 && x <= r.right + 12;
    if (inY && !divider && !key.startsWith("divider:")) {
      const reach = Math.min(56, (r.right - r.left) * .30);
      if (x >= r.left - 32 && x <= r.left + reach) add(key, "left", "local", r, Math.abs(x - r.left));
      if (x <= r.right + 32 && x >= r.right - reach) add(key, "right", "local", r, Math.abs(x - r.right));
    }
    if (inX) {
      if (Math.abs(y - r.top) <= 32) add(key, "above", "local", r, Math.abs(y - r.top));
      if (Math.abs(y - r.bottom) <= 32) add(key, "below", "local", r, Math.abs(y - r.bottom));
    }
  }
  if (x >= board.left && x <= board.right) for (const { rect, target } of rows.values()) {
    if (!target) continue;
    if (y < rect.top - 8 && y >= rect.top - 28) add(target, "above", "row", rect, Math.abs(y - rect.top) - 8);
    if (y > rect.bottom + 8 && y <= rect.bottom + 28) add(target, "below", "row", rect, Math.abs(y - rect.bottom) - 8);
  }
  options.sort((a, b) => a.score - b.score);
  const best = options[0];
  const retained = previous && options.find(o => same(o.drop, previous));
  if (retained && (!best || retained.score <= best.score + 8)) return retained;
  if (best) return best;
  if (fromDock && zones.length === 0 && inside(x, y, board)) return { drop: { kind: "restore" }, rect: board, score: 0 };
}

export function markerBox(match: Match): Box {
  const { drop, rect: r } = match;
  if (drop.kind !== "insert") return r;
  if (drop.side === "left" || drop.side === "right") {
    const edge = drop.side === "left" ? r.left : r.right;
    return { left: edge - 2, right: edge + 2, top: r.top, bottom: r.bottom };
  }
  const edge = drop.side === "above" ? r.top : r.bottom;
  return { left: r.left, right: r.right, top: edge - 2, bottom: edge + 2 };
}
