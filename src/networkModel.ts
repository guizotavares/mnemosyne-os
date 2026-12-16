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
export type Point = {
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
  controls?: { id: string; label: string; max: number }[];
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
const hues = {
  entry: "#64dcc2",
  firewall: "#ffac69",
  ice: "#ff6077",
  device: "#77b5ff",
  file: "#d092f8",
  node: "#a78bfa",
};
export function point(type: Category, x: number, y: number): Point {
  return {
    id: crypto.randomUUID(),
    type,
    name: types[type],
    x,
    y,
    color: hues[type],
    visible: true,
  };
}
export function clonePoint(
  n: Point,
  id = crypto.randomUUID() as string,
): Point {
  const copy = { ...n, id };
  if (n.controls) {
    copy.controls = n.controls.map((c) => ({ ...c, id: crypto.randomUUID() }));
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
