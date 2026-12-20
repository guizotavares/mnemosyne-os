import type { EnemyAbility } from "./enemyAbilities";

type TrackConfig = { trackColor?: string; specialBreath?: number[]; abilities?: EnemyAbility[] };
type NodeControl = TrackConfig & { id: string; label: string; max: number };

export const types = {
  entry: "Entrada",
  firewall: "Firewall",
  ice: "Black ICE",
  device: "Dispositivo",
  file: "Arquivo",
  node: "Nó",
};
export type Category = keyof typeof types;
export type Access = "entry" | "hacked" | "available" | "locked";
export const captions = {
  entry: "Ponto de partida",
  hacked: "Hackeado",
  available: "Acessível",
  locked: "Bloqueado",
};
export type Point = TrackConfig & {
  icon?: string;
  id: string;
  type: Category;
  name: string;
  x: number;
  y: number;
  color: string;
  visible: boolean;
  annotations?: string;
  width?: number;
  height?: number;
  health?: number;
  controls?: NodeControl[];
  marks?: Record<string, number>;
  override?: "locked" | "available";
  defense?: string;
  attack?: string;
  breath?: string;
  description?: string;
  effect?: string;
  status?: string;
  access?: Access;
  version?: number;
};
export type Link = {
  id: string;
  source: string;
  target: string;
  label: string;
  color: string;
};
export type Graph = { nodes: Point[]; edges: Link[] };
export type WriteNode = (
  node: Point,
  update: { key: string; value: number },
) => Promise<void>;
const hues: Record<Category, string> = {
  entry: "#64dcc2",
  firewall: "#ffac69",
  ice: "#ff6077",
  device: "#77b5ff",
  file: "#d092f8",
  node: "#a78bfa",
};
export const DEFAULT_EDGE_COLOR = "#9785cb";
export const LOCKED_NODE_COLOR = "#a0a1ac";

export function defaultNodeColor(type: Category): string {
  return hues[type];
}

// Access is mechanical; a custom identity must never mask a locked node.
export function nodeAccent(n: Point): string {
  if (n.visible && n.access === "locked") return LOCKED_NODE_COLOR;
  return /^#[0-9a-f]{6}$/i.test(n.color) ? n.color : defaultNodeColor(n.type);
}

// Missing overrides inherit dynamically; locked nodes retain their mechanical identity.
export function nodeTrackColor(n: Point, track: TrackConfig, editing = false): string {
  const accent = nodeAccent(editing ? { ...n, access: undefined } : n);
  if (!editing && n.visible && n.access === "locked") return accent;
  return /^#[0-9a-f]{6}$/i.test(track.trackColor ?? "") ? track.trackColor! : accent;
}

export function point(type: Category, x: number, y: number): Point {
  return {
    id: crypto.randomUUID(),
    type,
    name: types[type],
    ...(type === "ice" ? { health: 5 } : {}),
    x,
    y,
    color: defaultNodeColor(type),
    visible: true,
  };
}
export function clonePoint(
  n: Point,
  id = crypto.randomUUID() as string,
): Point {
  const copy = { ...structuredClone(n), id };
  if (copy.controls) {
    copy.controls = copy.controls.map((c) => ({ ...c, id: crypto.randomUUID() }));
  }
  delete copy.marks;
  delete copy.access;
  delete copy.override;
  delete copy.version;
  return copy;
}
export function cloneGraph(g: Graph) {
  const ids = new Map(g.nodes.map((n) => [n.id, crypto.randomUUID()]));
  return {
    nodes: g.nodes.map((n) => clonePoint(n, ids.get(n.id)!)),
    edges: g.edges.map((e) => ({
      ...e,
      id: crypto.randomUUID(),
      source: ids.get(e.source)!,
      target: ids.get(e.target)!,
    })),
    runners: [],
  };
}

// A busca pode ser feita sem acentos no teclado do celular.
function normalized(value: string) {
  return value.normalize("NFD").replace(/\p{M}/gu, "").trim().toLowerCase();
}
export function searchNodes(nodes: Point[], text: string) {
  const query = normalized(text);
  if (!query) return nodes;
  return nodes.filter((n) =>
    normalized([
      n.name.trim() || "Sem título",
      types[n.type],
      n.access && captions[n.access],
      n.annotations,
      n.description,
      n.effect,
      n.status,
      !n.visible ? "Privado" : "",
    ].join(" ")).includes(query)
  );
}

// Layout is explicit, deterministic and changes positions only.
// Undirected breadth-first layers preserve distance from the entry even in cycles.
export function organizeGraph(g: Graph, size: (n: Point) => { width: number; height: number }): Graph {
  if (g.nodes.length < 2) return g;
  const adjacency = new Map(g.nodes.map(n => [n.id, new Set<string>()]));
  for (const e of g.edges) {
    if (!adjacency.has(e.source) || !adjacency.has(e.target)) continue;
    adjacency.get(e.source)!.add(e.target);
    adjacency.get(e.target)!.add(e.source);
  }
  const byId = new Map(g.nodes.map(n => [n.id, n]));
  const remaining = new Set(byId.keys());
  const positions = new Map<string, { x: number; y: number }>();
  const dimensions = new Map(g.nodes.map(n => {
    const d = size(n);
    return [n.id, { width: Math.max(1, d.width), height: Math.max(1, d.height) }] as const;
  }));
  const gap = 96;
  const top = Math.min(...g.nodes.map(n => n.y));
  let left = Math.min(...g.nodes.map(n => n.x));
  const roots = [...g.nodes.filter(n => n.type === "entry"), ...g.nodes.filter(n => n.type !== "entry")];
  for (const root of roots) {
    if (!remaining.delete(root.id)) continue;
    const layers: string[][] = [[root.id]];
    for (let i = 0; i < layers.length; i++) {
      const next: string[] = [];
      for (const id of layers[i]) for (const neighbor of adjacency.get(id)!) {
        if (remaining.delete(neighbor)) next.push(neighbor);
      }
      if (next.length) layers.push(next);
    }
    const widths = layers.map(layer => layer.reduce((sum, id) => sum + dimensions.get(id)!.width, 0) + gap * (layer.length - 1));
    const span = Math.max(...widths);
    let y = top;
    layers.forEach((layer, i) => {
      const h = Math.max(...layer.map(id => dimensions.get(id)!.height));
      let x = left + (span - widths[i]) / 2;
      for (const id of layer) {
        const d = dimensions.get(id)!;
        positions.set(id, { x: Math.round(x), y: Math.round(y + (h - d.height) / 2) });
        x += d.width + gap;
      }
      y += h + gap;
    });
    left += span + gap * 2;
  }
  return { ...g, nodes: g.nodes.map(n => ({ ...n, ...positions.get(n.id)! })) };
}
