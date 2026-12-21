import { UiIcon } from "./ui/UiIcon";
import { ModulePalette } from "./ui/ModulePalette";
import { Select } from "./ui/Select";
import { confirmAction } from "./confirmAction";
import { RichTextEditor } from "./RichTextEditor";
import { RichTextView } from "./RichTextView";
import { plainRichText } from "./richText";
import { useLayerBack } from "./useLayerBack";
import { persist, read } from "./local";
import { Icon, Picker } from "./Icons";
import { TrackEditor, AbilityEditor, AbilityList } from "./SceneMechanics";
import { Meter } from "./Resources";
import {
  type CSSProperties,
  memo,
  type RefObject,
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
} from "react";
import {
  Background,
  BackgroundVariant,
  BaseEdge,
  ConnectionMode,
  type Edge,
  EdgeLabelRenderer,
  type EdgeProps,
  getSmoothStepPath,
  Handle,
  type Node,
  type NodeProps,
  Position,
  ReactFlow,
  ReactFlowProvider,
  useReactFlow,
  useNodesState,
  ViewportPortal,
} from "@xyflow/react";
import "@xyflow/react/dist/style.css";
import "./network.css";
import {
  captions,
  type Category,
  clonePoint,
  defaultNodeColor,
  DEFAULT_EDGE_COLOR,
  nodeAccent,
  nodeTrackColor,
  organizeGraph,
  type Graph,
  type Link,
  type Point,
  point,
  searchNodes,
  types,
  type WriteNode,
} from "./networkModel";

const W = 220, H = 135;
const OVERVIEW_ZOOM = .62;
function notes(n: Point) {
  return n.annotations ??
    [n.description, n.effect].filter(Boolean).join("\n\n");
}
function width(n: Point) {
  if (n.width != null) return n.width;
  if (n.type === "ice") {
    // Balance the natural height against width without clipping rich text.
    const groups = [n.abilities ?? [], ...(n.controls ?? []).map(c => c.abilities ?? [])];
    const entries = groups.flat();
    const textLength = plainRichText(notes(n)).length +
      entries.reduce((sum, a) => sum + plainRichText(a.effect ?? "").length + a.name.length, 0);
    const baseHeight = 160 + (n.controls?.length ?? 0) * 58 +
      entries.length * 52 + groups.filter(g => g.length).length * 24;
    const area = textLength * 105;
    const balanced = (baseHeight + Math.sqrt(baseHeight * baseHeight + 4 * area)) / 2;
    return Math.min(720, Math.max(300, Math.ceil(balanced / 20) * 20));
  }
  return Math.max(
      W,
      Math.min(440, 180 + Math.max(n.name.length * 7, plainRichText(notes(n)).length * 1.4)),
    );
}
function health(n: Point) {
  return n.health ??
    (/^[1-9][0-9]?$/.test(n.breath ?? "") ? Number(n.breath) : undefined);
}
function NodeMeters(
  { p, set }: { p: Point; set?: (key: string, v: number) => void },
) {
  const limit = health(p);
  const controls = p.controls ?? [];
  if (p.type !== "ice" && !controls.length && !p.abilities?.length) return null;
  return (
    <div className="nodrag nowheel node-meters">
      {p.type === "ice" && !limit && <small>Fôlego não definido</small>}
      {p.type === "ice" && limit && (
        <Meter
          title="Fôlego perdido"
          max={limit}
          specialSegments={p.specialBreath}
          value={p.marks?.health ?? 0}
          trackColor={nodeTrackColor(p, p)}
          change={set ? (v) => set("health", v) : undefined}
        />
      )}
      <AbilityList item={p} />
      {controls.filter((c) => c.max > 1).map((c) => (
        <div key={c.id}>
          <Meter
            trackColor={nodeTrackColor(p, c)}
            specialSegments={c.specialBreath}
            title={c.label || "Barra"}
            max={c.max}
            value={p.marks?.[c.id] ?? 0}
            change={set ? (v) => set(c.id, v) : undefined}
          />
          <AbilityList item={c} />
        </div>
      ))}
      <div className="node-blocks">
        {controls.filter((c) => c.max === 1).map((c) => (
          <button
            type="button"
            disabled={!set}
            key={c.id}
            aria-pressed={!!p.marks?.[c.id]}
            onClick={() => set?.(c.id, p.marks?.[c.id] ? 0 : 1)}
          >
            {c.label || "Bloco"} {p.marks?.[c.id] ? "✓" : "○"}
          </button>
        ))}
      </div>
    </div>
  );
}
function NodeOptions(
  { p, marks, patch }: { p: Point; marks?: Point["marks"]; patch: (v: Partial<Point>) => void },
) {
  const controls = p.controls ?? [];
  type Control = typeof controls[number];
  const editControl = (control: Control, changes: Partial<Control>) =>
    patch({ controls: controls.map(c => c === control ? { ...c, ...changes } : c) });
  return (
    <>
      <div className="net-section-group">
        <div className="net-combat-fields">
          <label>Defesa<input maxLength={4000} value={p.defense ?? ""} onChange={e => patch({ defense: e.target.value })} /></label>
          {p.type === "ice" && <label>Ataque<input maxLength={4000} value={p.attack ?? ""} onChange={e => patch({ attack: e.target.value })} /></label>}
        </div>
        <div className="net-rich-field">
          Descrição<RichTextEditor label="Descrição do nó" value={notes(p)} onChange={v => patch({ annotations: v })} onBlur={() => {}} />
        </div>
        {p.type === "ice" && (
          <>
            <TrackEditor title="Fôlego" trackColor={nodeTrackColor(p, p, true)} palette={<ModulePalette label="Cor do fôlego" value={p.trackColor} defaultColor={nodeTrackColor(p, {}, true)} onChange={trackColor => patch({ trackColor })} onReset={() => patch({ trackColor: undefined })} />} capacity={health(p) ?? 0}
              minimum={marks?.health ?? 0} maximum={99} positions={p.specialBreath}
              change={(size, specialBreath) => patch({
                health: size || undefined, specialBreath,
                ...(!size && /^[1-9][0-9]?$/.test(p.breath ?? "") ? { breath: undefined } : {}),
              })} />
            <AbilityEditor item={p} advantages patch={patch} />
            {p.breath && !health(p) && (
              <small>Fôlego anterior · {p.breath}</small>
            )}
          </>
        )}
      </div>
      <div className="net-section-group">
        <h4>Controles</h4>
        {controls.map((c) => (
          <div className="node-option" key={c.id}>
            <label>
              {c.max === 1 ? "Bloco" : "Barra"}
              <input
                maxLength={80}
                value={c.label}
                onChange={(e) => editControl(c, { label: e.target.value })}
              />
            </label>
            <button
              type="button"
              aria-label={"Remover " + c.label}
              onClick={() => patch({ controls: controls.filter((x) => x !== c) })}
            >
              ×
            </button>
            {c.max > 1 && <div className="node-track-config">
              <TrackEditor title="Contador" trackColor={nodeTrackColor(p, c, true)} palette={<ModulePalette label="Cor da barra" value={c.trackColor} defaultColor={nodeTrackColor(p, {}, true)} onChange={trackColor => editControl(c, { trackColor })} onReset={() => editControl(c, { trackColor: undefined })} />} capacity={c.max} minimum={Math.max(2, marks?.[c.id] ?? 0)}
                maximum={99} positions={c.specialBreath}
                change={(max, specialBreath) => editControl(c, { max, specialBreath })} />
              <AbilityEditor item={c} patch={changes => editControl(c, changes)} />
            </div>}
          </div>
        ))}
        <div className="net-bar">
          {[1, 4].map((max) => (
            <button
              type="button"
              key={max}
              disabled={controls.length >= 40}
              onClick={() =>
                patch({
                  controls: [...controls, {
                    id: crypto.randomUUID(),
                    max,
                    label: "",
                  }],
                })}
            >
              {max === 1 ? "+ Bloco" : "+ Barra"}
            </button>
          ))}
        </div>
      </div>
      <details className="net-section-group net-node-appearance">
        <summary>Tamanho do nó</summary>
        
          {(["width", "height"] as const).map((k) => (
            <label key={k}>
              {k === "width" ? "Largura" : "Altura"} · {p[k] ?? "Automática"}
              <input type="number" aria-label={k === "width" ? "Largura exata" : "Altura exata"} min={k === "width" ? 180 : 120} max={1200} defaultValue={p[k] ?? (k === "width" ? width(p) : H)} key={p.id + k + p[k]} onBlur={e => { const v = e.target.valueAsNumber; if (Number.isFinite(v)) patch({ [k]: Math.min(1200, Math.max(k === "width" ? 180 : 120, v)) }); }} />
              <input
                type="range"
                min={k === "width" ? 180 : 120}
                max={1200}
                step={10}
                value={p[k] ?? (k === "width" ? width(p) : H)}
                onChange={(e) => patch({ [k]: Number(e.target.value) })}
              />
            </label>
          ))}
          <button
            type="button"
            onClick={() => patch({ width: undefined, height: undefined })}
          >
            Tamanho automático
          </button>
      </details>
    </>
  );
}
const icons: Record<Category, string> = {
  entry: "M14 4h6v16h-6M3 12h12m-5-5 5 5-5 5",
  firewall: "M3 5h18v14H3zM3 10h18M3 15h18M9 5v5m7 0v5m-7 0v4",
  ice: "M12 2 21 7v8l-9 7-9-7V7zM8 9l8 6m0-6-8 6",
  device: "M3 4h18v13H3zM12 17v4m-5 0h10",
  file: "M6 2h8l5 5v15H6zM13 2v6h6M9 12h7m-7 4h6",
  node: "M12 2 22 12 12 22 2 12zM12 8l4 4-4 4-4-4z",
};
function Glyph({ kind }: { kind: Category }) {
  return (
    <svg
      width="21"
      height="21"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.8"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <path d={icons[kind]} />
    </svg>
  );
}
type MapNode = Node<
  { p: Point; origin: boolean },
  "station"
>;
type MapEdge = Edge<{ e: Link; signal?: string; pick?: () => void }, "wire">;
function AccessIcon({ access }: { access: NonNullable<Point["access"]> }) {
  if (access === "entry") return <Glyph kind="entry" />;
  if (access === "available") return <UiIcon name="key" />;
  return <UiIcon name={access === "locked" ? "lock" : "unlock"} />;
}
function AccessLabel({ node, list = false }: { node: Point; list?: boolean }) {
  if (!node.visible) return <span className="access"><UiIcon name="eye-off" />{list ? "Privado" : "Só Diretor"}</span>;
  const { access } = node;
  return <span className={access ? "access net-" + access : "access"}>
    {access ? <><AccessIcon access={access} />{captions[access]}</> : list ? types[node.type] : "Visível"}
  </span>;
}
function NodeKind({ node }: { node: Point }) {
  return <small>{types[node.type]}{node.type === "ice" && !!node.marks?.alert &&
    <span className="ice-alert-label"> · ALERTA ATIVO</span>}</small>;
}
function NodeFacts({ p }: { p: Point }) {
  if (!p.defense && !(p.type === "ice" && p.attack)) return null;
  return (
    <dl className="node-facts">
      {p.defense && <div className="node-defense"><dt><UiIcon name="shield" />Defesa</dt><dd>{p.defense}</dd></div>}
      {p.type === "ice" && p.attack && <div className="node-attack"><dt><UiIcon name="target" />Ataque</dt><dd>{p.attack}</dd></div>}
    </dl>
  );
}
const Station = memo(
  function Station({ data, isConnectable }: NodeProps<MapNode>) {
    const { p, origin } = data;
    return (
      <div
        className={"station " + (p.type === "ice" ? "black-ice " : "") +
          (origin ? "origin " : "") + (p.type === "ice" && !!p.marks?.alert ? "alerted " : "") + (p.visible ? "" : "private")}
        style={{
          "--node": nodeAccent(p),
        } as CSSProperties}
        title={[p.name, p.defense, plainRichText(notes(p))].filter(
          Boolean,
        ).join(" · ")}
      >
        <div className="station-heading">
          <span className="station-icon">{p.icon ? <Icon value={p.icon} /> : <Glyph kind={p.type} />}</span>
          <div className="station-title" data-name={p.name.trim() || "Sem título"}>
            <NodeKind node={p} />
            <b>{p.name.trim() || "Sem título"}</b>
          </div>
        </div>
        <div className="node-info nowheel nodrag">
          {notes(p) && <div className="node-notes"><RichTextView value={notes(p)} /></div>}
          <NodeFacts p={p} />
          <NodeMeters p={p} />
        </div>
        <AccessLabel node={p} />
        {[Position.Left, Position.Top, Position.Right, Position.Bottom].map(
          (pos) => (
            <Handle
              key={pos}
              id={pos}
              position={pos}
              type="source"
              isConnectable={isConnectable}
            />
          ),
        )}
      </div>
    );
  },
);
function Wire(props: EdgeProps<MapEdge>) {
  const { e } = props.data!;
  const flow = useReactFlow<MapNode, MapEdge>();
  const a = flow.getInternalNode(props.source);
  const b = flow.getInternalNode(props.target);
  let { sourceX, sourceY, targetX, targetY } = props;
  // Slide the visual attachment along facing borders when their spans overlap.
  // Keep the actual connection IDs and handles unchanged.
  if (a && b) {
    const ap = a.internals.positionAbsolute, bp = b.internals.positionAbsolute;
    const aw = a.measured.width ?? a.width ?? 0;
    const ah = a.measured.height ?? a.height ?? 0;
    const bw = b.measured.width ?? b.width ?? 0;
    const bh = b.measured.height ?? b.height ?? 0;
    const horizontal = (props.sourcePosition === Position.Right && props.targetPosition === Position.Left && sourceX <= targetX) ||
      (props.sourcePosition === Position.Left && props.targetPosition === Position.Right && sourceX >= targetX);
    const vertical = (props.sourcePosition === Position.Bottom && props.targetPosition === Position.Top && sourceY <= targetY) ||
      (props.sourcePosition === Position.Top && props.targetPosition === Position.Bottom && sourceY >= targetY);
    if (horizontal && ah > 0 && bh > 0) {
      const lo = Math.max(ap.y, bp.y) + 12;
      const hi = Math.min(ap.y + ah, bp.y + bh) - 12;
      if (lo <= hi) sourceY = targetY = Math.max(lo, Math.min(hi, (sourceY + targetY) / 2));
    } else if (vertical && aw > 0 && bw > 0) {
      const lo = Math.max(ap.x, bp.x) + 12;
      const hi = Math.min(ap.x + aw, bp.x + bw) - 12;
      if (lo <= hi) sourceX = targetX = Math.max(lo, Math.min(hi, (sourceX + targetX) / 2));
    }
  }
  const [path, x, y] = getSmoothStepPath({ ...props, sourceX, sourceY, targetX, targetY, borderRadius: 6, offset: 16 });
  return (
    <>
      <BaseEdge
        path={path}
        interactionWidth={22}
        style={{
          stroke: e.color,
          strokeWidth: 2.4,
        }}
      />
      {props.data?.signal && <path key={props.data.signal} className="net-signal" d={path} pathLength={1}
        data-reverse={props.data.signal === props.target} aria-hidden="true" />}
      {e.label && (
        <EdgeLabelRenderer>
          <div
            className="wire-text nodrag nopan"
            style={{
              transform: "translate(-50%,-50%) translate(" + x + "px," + y +
                "px)",
              borderColor: e.color,
            }}
            title={e.label}
            onClick={() => props.data?.pick?.()}
          >
            {e.label}
          </div>
        </EdgeLabelRenderer>
      )}
    </>
  );
}
const nodeTypes = { station: Station }, edgeTypes = { wire: Wire };
type Props = {
  memory: string;
  moduleId: string;
  seq?: number;
  graph: Graph;
  liveNodes?: Point[];
  update?: (g: Graph) => void;
  write?: WriteNode;
  director?: boolean;
};
export default function Network(props: Props) {
  return (
    <ReactFlowProvider>
      <Board {...props} />
    </ReactFlowProvider>
  );
}
function Board(
  { graph, liveNodes, update: modify, write, director, memory, moduleId }: Props,
) {
  const pref = "mn.net." + memory + "." + moduleId;
  const [locked, setLock] = useState(() => read("mn.read." + memory, false));
  const update = locked ? undefined : modify;
  const { nodes, edges } = graph, editing = !!update;
  const [initial] = useState(() =>
    read<{ x: number; y: number; zoom: number; id?: string } | undefined>(
      pref,
      undefined,
    )
  );
  const camera =
    initial && Number.isFinite(initial.x) && Number.isFinite(initial.y) &&
      initial.zoom > 0 && initial.zoom <= 2.2 &&
      nodes.some((n) => n.id === initial.id)
      ? initial
      : undefined;
  const mapId = useId();
  const [overview, setOverview] = useState((camera?.zoom ?? 1) < OVERVIEW_ZOOM);
  const flow = useReactFlow<MapNode, MapEdge>();
  const [chosen, pick] = useState(camera?.id ?? nodes[0]?.id ?? ""),
    [source, link] = useState(""),
    [search, filter] = useState("");
  const [mode, display] = useState<"map" | "list">("map"),
    [expanded, expand] = useState(false),
    [inspecting, inspect] = useState(false);
  const [collapsed, collapse] = useState(false);
  useLayerBack(expanded, () => { inspect(false); expand(false); });
  const [category, template] = useState<Category>("node");
  const [guide, setGuide] = useState<{ x?: number; y?: number; px: number; py: number } | null>(null);
  function alignDrag(n: MapNode) {
    const current = flow.getInternalNode(n.id);
    const w = current?.measured.width ?? n.width ?? width(n.data.p);
    const h = current?.measured.height ?? n.height ?? H;
    const tolerance = Math.max(9, Math.min(24, 10 / flow.getZoom()));
    let x = n.position.x, y = n.position.y;
    let bestX = tolerance, bestY = tolerance;
    const lines: { x?: number; y?: number } = {};
    for (const other of nodes) {
      if (other.id === n.id) continue;
      const measured = flow.getInternalNode(other.id)?.measured;
      const ow = measured?.width ?? width(other), oh = measured?.height ?? other.height ?? H;
      if (Math.abs(other.x - x) > 900 || Math.abs(other.y - y) > 900) continue;
      // Compare corresponding centers and edges, not a center to an edge.
      for (const a of [.5, 0, 1]) {
        const b = a;
        const gx = other.x + ow * b, gy = other.y + oh * b;
        const dx = gx - (n.position.x + w * a), dy = gy - (n.position.y + h * a);
        if (Math.abs(dx) < bestX) { bestX = Math.abs(dx); x = n.position.x + dx; lines.x = gx; }
        if (Math.abs(dy) < bestY) { bestY = Math.abs(dy); y = n.position.y + dy; lines.y = gy; }
      }
    }
    return { x, y, lines };
  }
  useEffect(() => {
    const clear = () => setGuide(null);
    window.addEventListener("pointercancel", clear);
    window.addEventListener("blur", clear);
    return () => {
      window.removeEventListener("pointercancel", clear);
      window.removeEventListener("blur", clear);
    };
  }, []);
  useEffect(() => { setGuide(null); }, [mode, expanded, editing]);
  const [hint, say] = useState("");
  const detail = useRef<HTMLDivElement>(null);
  const netRoot = useRef<HTMLDivElement>(null);
  const clipboard = useRef<Point | null>(null);
  const sheetDrag = useRef<{ y: number; pointer: number } | null>(null);
  const centerFrame = useRef<number | null>(null);
  useEffect(() => () => { if (centerFrame.current !== null) cancelAnimationFrame(centerFrame.current); }, []);
  const title = useRef<HTMLInputElement>(null);
  const pending = useRef<"editing" | "saving" | null>(null);
  const untitled = editing && nodes.find((n) => !n.name.trim());
  function fixTitle() {
    if (!untitled) return;
    pick(untitled.id);
    link("");
    say("");
    center(untitled);
    inspect(true);
    requestAnimationFrame(() => {
      title.current?.focus();
      title.current?.select();
    });
  }
  function canLeaveNode() {
    if (pending.current === "saving") return false;
    return !pending.current ||
      confirm("Descartar a edição do estado deste nó?");
  }
  useEffect(() => {
    detail.current?.scrollTo(0, 0);
  }, [chosen]);
  const byId = useMemo(() => new Map(nodes.map((n) => [n.id, n])), [nodes]);
  const p = byId.get(chosen), e = edges.find((edge) => edge.id === chosen);
  const list = useMemo(
    () => mode === "list" ? searchNodes(nodes, search) : [],
    [mode, nodes, search],
  );
  const reduced = matchMedia("(prefers-reduced-motion: reduce)").matches;
  const duration = reduced ? 0 : 180;
  function organize() {
    if (!update || nodes.length < 2) return;
    const next = organizeGraph(graph, (n) => {
      const measured = flow.getInternalNode(n.id)?.measured;
      return { width: measured?.width ?? width(n), height: measured?.height ?? n.height ?? H };
    });
    update(next);
  }
  function fit() {
    void flow.fitView({ padding: "6%", duration, maxZoom: 1.12 });
  }
  useEffect(() => {
    if (!expanded && !inspecting) return;
    const close = (e: KeyboardEvent) => {
      if (e.key === "Escape" && !document.querySelector("dialog[open]")) {
        if (inspecting && detail.current && getComputedStyle(detail.current.querySelector(".net-sheet-close") ?? detail.current).display !== "none") inspect(false);
        else if (expanded) { inspect(false); expand(false); }
      }
    };
    window.addEventListener("keydown", close);
    return () => {
      window.removeEventListener("keydown", close);
    };
  }, [expanded, inspecting]);
  function center(n: Point) {
    display("map");
    inspect(false);
    if (centerFrame.current !== null) cancelAnimationFrame(centerFrame.current);
    centerFrame.current = requestAnimationFrame(() => {
      centerFrame.current = requestAnimationFrame(() => {
        centerFrame.current = null;
        void flow.setCenter(n.x + width(n) / 2, n.y + (n.height ?? H) / 2, {
          zoom: 1,
          duration,
        });
      });
    });
  }
  function connect(a: string, b: string) {
    link("");
    if (!update || a === b || !byId.has(a) || !byId.has(b)) return;
    const found = edges.find((e) =>
      e.source === a && e.target === b || e.source === b && e.target === a
    );
    if (found) {
      pick(found.id);
      say("Estes nós já estão conectados.");
      return;
    }
    const edge = {
      source: a,
      target: b,
      color: DEFAULT_EDGE_COLOR,
      label: "",
      id: crypto.randomUUID(),
    };
    update({ nodes, edges: [...edges, edge] });
    pick(edge.id);
    say("");
  }
  function select(id: string) {
    if (id !== chosen && !canLeaveNode()) return false;
    say("");
    if (source && byId.has(id)) connect(source, id);
    else {
      link("");
      pick(id);
    }
    return true;
  }
  function add(copy = false, connected = false, copied?: Point) {
    if (!update) return;
    const from = copied ?? (copy && p ? p : undefined);
    const anchor = p ?? byId.get(e?.target ?? "") ?? nodes.at(-1);
    const x = anchor ? anchor.x + width(anchor) + 80 : 0;
    let y = anchor?.y ?? 0;
    const column = nodes.filter((n) => Math.abs(n.x - x) < W + 20);
    while (column.some((n) => Math.abs(n.y - y) < H + 20)) y += H + 24;
    const n = from
      ? {
        ...clonePoint(from),
        x,
        y,
        name: (from.name + " · Cópia").slice(0, 160),
      }
      : point(category, x, y);
    update({ nodes: [...nodes, n], edges: connected && p ? [...edges, { id: crypto.randomUUID(), source: p.id, target: n.id, color: DEFAULT_EDGE_COLOR, label: "" }] : edges });
    pick(n.id);
    link("");
    say("");
    center(n);
    inspect(true);
  }
  function changeNode(id: string, patch: Partial<Point>) {
    update?.({
      edges,
      nodes: nodes.map((n) => n.id === id ? { ...n, ...patch } : n),
    });
  }
  function changeEdge(patch: Partial<Link>) {
    update?.({
      nodes,
      edges: edges.map((l) => l.id === chosen ? { ...l, ...patch } : l),
    });
  }
  async function remove(immediate = false) {
    if (!update || !chosen) return;
    if (!immediate &&
      !await confirmAction(
        p
          ? "Excluir este nó e suas conexões do rascunho?"
          : "Desconectar estes nós?",
      )
    ) return;
    const next = nodes.filter((n) => n.id !== chosen);
    update?.({
      nodes: next,
      edges: edges.filter((l) => ![l.id, l.source, l.target].includes(chosen)),
    });
    pick(e?.source ?? next[0]?.id ?? "");
    link("");
  }
  useEffect(() => {
    if (!editing || !update) return;
    function shortcuts(ev: KeyboardEvent) {
      const target = ev.target;
      if (!(target instanceof HTMLElement) || !netRoot.current?.contains(target) || target.closest("input,textarea,select,button,[contenteditable],.gi-panel") || ev.repeat || ev.defaultPrevented) return;
      const key = ev.key.toLowerCase(), mod = ev.ctrlKey || ev.metaKey;
      if (mod && key === "c" && p && !window.getSelection()?.toString()) { clipboard.current = clonePoint(p); }
      else if (mod && key === "v" && clipboard.current) add(true, false, clipboard.current);
      else if (mod && key === "d" && p) add(true);
      else if (key === "delete" || key === "backspace") { if (!p && !e) return; remove(true); }
      else if (key === "n" && !mod && !ev.altKey) add(false, ev.shiftKey);
      else if (key === "c" && !mod && !ev.altKey && p) link(p.id);
      else return;
      ev.preventDefault(); ev.stopPropagation();
    }
    window.addEventListener("keydown", shortcuts, true);
    return () => window.removeEventListener("keydown", shortcuts, true);
  });
  const modelNodes: MapNode[] = useMemo(() =>
    nodes.map((n) => ({
      id: n.id,
      type: "station",
      position: { x: n.x, y: n.y },
      width: width(n),
      height: n.height,
      data: { p: n, origin: n.id === source },
      selected: n.id === chosen,
      ariaLabel: (n.name.trim() || "Sem título") +
        (n.access ? ", " + captions[n.access] : ""),
    })), [nodes, chosen, source]);
  const [mapNodes, setMapNodes, onNodesChange] = useNodesState<MapNode>(modelNodes);
  // Preserve React Flow's measured dimensions and transient drag state.
  useEffect(() => {
    setMapNodes((current) => {
      const previous = new Map(current.map((node) => [node.id, node]));
      return modelNodes.map((node) => {
        const old = previous.get(node.id);
        if (!old) return node;
        return {
          ...old,
          ...node,
          position: old.dragging ? old.position : node.position,
        };
      });
    });
  }, [modelNodes, setMapNodes]);
  const mapEdges: MapEdge[] = useMemo(() =>
    edges.filter((edge) => byId.has(edge.source) && byId.has(edge.target)).map((edge) => {
      const a = byId.get(edge.source)!, b = byId.get(edge.target)!;
      const dx = b.x - a.x, dy = b.y - a.y;
      const dirs = Math.abs(dx) > Math.abs(dy) * 1.4
        ? (dx > 0 ? ["right", "left"] : ["left", "right"])
        : (dy > 0 ? ["bottom", "top"] : ["top", "bottom"]);
      const active = chosen === edge.id || chosen === a.id || chosen === b.id;
      return {
        id: edge.id,
        className: active ? "net-route" : undefined,
        source: a.id,
        target: b.id,
        sourceHandle: dirs[0],
        targetHandle: dirs[1],
        type: "wire",
        data: {
          e: edge,
          signal: active ? chosen : undefined,
          pick: () => {
            if (!canLeaveNode()) return;
            pick(edge.id);
            link("");
            say("");
          },
        },
        ariaLabel: edge.label || a.name + " — " + b.name,
      };
    }), [byId, edges, chosen]);
  const connected = p
    ? edges.filter((l) => l.source === p.id || l.target === p.id)
    : [];
  if (modify && !expanded) {
    return (
      <button
        type="button"
        className="accent"
        onClick={() => expand(true)}
      >
        Editar rede em tela cheia
      </button>
    );
  }
  const selected = nodes.find((n) => n.id === source);
  return (
    <div
      ref={netRoot} tabIndex={0} onPointerDown={ev => { if (ev.currentTarget.contains(ev.target as HTMLElement) && !(ev.target as HTMLElement).closest("input,textarea,select,button,[contenteditable],.gi-panel")) netRoot.current?.focus({preventScroll:true}); }}
      className={"net-map " + (expanded ? "net-full" : "") + (inspecting ? " net-inspecting" : "")}
      onKeyDown={(event) => {
        if (!event.currentTarget.contains(event.target as HTMLElement)) return;
        // Os campos da rede ficam dentro do formulário de cena.
        if (
          event.key === "Enter" && event.target instanceof HTMLInputElement &&
          ["search", "text"].includes(event.target.type)
        ) {
          event.preventDefault();
          if (event.target.type === "search" && list.length === 1) {
            if (select(list[0].id) && !source) inspect(true);
          }
        }
      }}
    >
      <div className="net-toolbar">
        <div className="net-toolbar-main">
          <div className="net-switch" role="group" aria-label="Visualização da rede">
            <button type="button" className="net-icon-button" aria-label="Mapa" title="Mapa" aria-pressed={mode === "map"} onClick={() => { display("map"); inspect(false); }}><svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><rect x="9" y="2" width="6" height="6" rx="1"/><rect x="2" y="16" width="6" height="6" rx="1"/><rect x="16" y="16" width="6" height="6" rx="1"/><path d="M12 8v4H5v4m7-4h7v4"/></svg></button>
            <button type="button" className="net-icon-button" aria-label={`Lista de nós (${nodes.length})`} title={`Lista de nós (${nodes.length})`} aria-pressed={mode === "list"} onClick={() => { display("list"); inspect(false); }}><svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M9 6h12M9 12h12M9 18h12M3 6h1M3 12h1M3 18h1"/></svg></button>
          </div>
          <div className="net-toolbar-actions">
            <button type="button" className="net-detail-toggle net-icon-button" aria-expanded={!collapsed} aria-controls={mapId + "-detail"} aria-label={collapsed ? "Abrir painel lateral" : "Recolher painel lateral"} title={collapsed ? "Abrir painel lateral" : "Recolher painel lateral"} onClick={() => collapse(v => !v)}>
              <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d={collapsed ? "M15 6l-6 6 6 6" : "M9 6l6 6-6 6"}/></svg>
            </button>
            {modify && (
              <button type="button" aria-pressed={locked} title={locked ? "Desbloquear edição" : "Ativar modo leitura"} aria-label={locked ? "Desbloquear edição" : "Ativar modo leitura"} onClick={() => {
                setLock(!locked);
                persist("mn.read." + memory, !locked);
                link("");
              }}>
                {locked ? "Leitura" : "Edição"}
              </button>
            )}
            <button type="button" className="net-expand net-icon-button" aria-label={modify ? "Voltar à cena" : expanded ? "Sair da tela cheia" : "Ampliar"} title={modify ? "Voltar à cena" : expanded ? "Sair da tela cheia" : "Ampliar"} onClick={() => { inspect(false); expand(!expanded); }}>
              <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d={expanded ? "M9 3v6H3m12-6v6h6M3 15h6v6m12-6h-6v6" : "M3 9V3h6m6 0h6v6M3 15v6h6m6 0h6v-6"}/></svg>
            </button>
          </div>
        </div>
        {editing && (
          <div className="net-tools">
            <Select aria-label="Modelo de nó" value={category} onChange={(ev) => template(ev.target.value as Category)}>
              {Object.entries(types).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
            </Select>
            <button className="accent" type="button" onClick={() => add()}>+ Nó</button>
            <button type="button" aria-pressed={!!source} disabled={!p && !source} onClick={() => {
              link(source ? "" : chosen);
              inspect(false);
              say("");
            }}>{source ? "Cancelar" : "Conectar"}</button>
          </div>
        )}
      </div>
      {untitled && (
        <div className="net-hint" role="alert">
          Há um nó sem título.{" "}
          <button type="button" onClick={fixTitle}>Corrigir título</button>
        </div>
      )}
      {editing && !selected && !untitled && !nodes.some((n) => n.visible && n.type === "entry") && (
        <p className="net-guide">Sem Entrada visível, a equipe não tem por onde começar.</p>
      )}
      {selected && (
        <p className="net-hint">
          De {selected.name} · selecione o outro nó no mapa ou na lista.
        </p>
      )}
      {hint && <p className="net-hint">{hint}</p>}
      <div className={"net-body" + (collapsed ? " net-detail-collapsed" : "")}>
        <div className="net-mobile-inspector">
          <button type="button" style={{ "--node": p ? nodeAccent(p) : "var(--net-accent)" } as CSSProperties}
            aria-expanded={inspecting} aria-controls={mapId + "-detail"} onClick={() => inspect(!inspecting)}>
            <span>{inspecting ? "‹ Voltar à rede" : p ? p.name.trim() || "Sem título" : e ? "Conexão selecionada" : "Detalhes"}</span>
            {!inspecting && !editing && p?.visible && p.access &&
              <AccessLabel node={p} />}
            {!inspecting && <span className="net-inspector-action">{editing ? "Editar" : "Ver"} ›</span>}
          </button>
        </div>
        <div className="net-view">
          {mode === "map"
            ? (
              <div className="flow-frame" data-overview={overview && !editing}>
                <ReactFlow<MapNode, MapEdge>
                  id={mapId}
                  nodes={mapNodes}
                  edges={mapEdges}
                  nodeTypes={nodeTypes}
                  edgeTypes={edgeTypes}
                  elevateEdgesOnSelect={false}
                  elevateNodesOnSelect={false}
                  nodesDraggable={editing}
                  nodesConnectable={editing}
                  connectionMode={ConnectionMode.Loose}
                  onConnect={(c) => connect(c.source, c.target)}
                  onNodeClick={(_, n) => { if (select(n.id) && !source) inspect(true); }}
                  onEdgeClick={(_, l) => { if (select(l.id) && !source) inspect(true); }}
                  onNodesChange={onNodesChange}
                  onNodeDrag={(_, n) => {
                    const { lines } = alignDrag(n);
                    setGuide({ ...lines, px: n.position.x, py: n.position.y });
                  }}
                  onNodeDragStop={(_, n) => {
                    const { x, y } = alignDrag(n);
                    setGuide(null);
                    changeNode(n.id, { x: Math.round(x), y: Math.round(y) });
                  }}
                  onNodeDoubleClick={(_, n) => { const node = byId.get(n.id); if (node) center(node); }}
                  zoomOnDoubleClick={false}
                  snapToGrid
                  snapGrid={[16, 16]}
                  deleteKeyCode={null}
                  minZoom={.001}
                  maxZoom={2.2}
                  onlyRenderVisibleElements={nodes.length > 75}
                  defaultViewport={camera}
                  onMove={(_, v) => setOverview(v.zoom < OVERVIEW_ZOOM)}
                  onMoveEnd={(_, v) => persist(pref, { ...v, id: chosen })}
                  fitView={!camera}
                  fitViewOptions={{ padding: "6%", maxZoom: 1.06 }}
                >
                  <Background variant={BackgroundVariant.Lines} gap={64} lineWidth={1} color="var(--net-grid)" />
                  {editing && guide && (
                    <ViewportPortal>
                      {guide.x !== undefined && <div aria-hidden="true" style={{ position: "absolute", left: guide.x, top: guide.py - 1000, height: 2000, borderLeft: "1px dashed #d0bbfa", pointerEvents: "none" }} />}
                      {guide.y !== undefined && <div aria-hidden="true" style={{ position: "absolute", top: guide.y, left: guide.px - 1000, width: 2000, borderTop: "1px dashed #d0bbfa", pointerEvents: "none" }} />}
                    </ViewportPortal>
                  )}
                </ReactFlow>
                {!nodes.length && (
                  <div className="net-empty">
                    {editing
                      ? "Adicione um nó para começar."
                      : "Sem nós revelados."}
                  </div>
                )}
                <div className="net-zoom">
                  <button
                    type="button"
                    aria-label="Reduzir mapa"
                    title="Reduzir mapa"
                    onClick={() => flow.zoomOut({ duration })}
                  >
                    <UiIcon name="minus" />
                  </button>
                  <button
                    type="button"
                    aria-label="Aproximar mapa"
                    title="Aproximar mapa"
                    onClick={() => flow.zoomIn({ duration })}
                  >
                    <UiIcon name="plus" />
                  </button>
                  <button type="button" className="net-fit" onClick={fit} aria-label="Enquadrar mapa" title="Enquadrar mapa"><span>Enquadrar</span><svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" aria-hidden="true"><path d="M9 3H3v6m12-6h6v6M3 15v6h6m12-6v6h-6"/><circle cx="12" cy="12" r="3"/></svg></button>
                  {editing && <button type="button" disabled={nodes.length < 2} onClick={organize}>Organizar</button>}
                </div>
              </div>
            )
            : (
              <div className="net-list">
                <input
                  type="search"
                  placeholder="Buscar nó ou estado"
                  aria-label="Buscar nó ou estado"
                  value={search}
                  onChange={(ev) => filter(ev.target.value)}
                />
                {list.map((n) => (
                  <button
                    key={n.id}
                    type="button"
                    aria-current={n.id === chosen}
                    style={{ "--node": nodeAccent(n) } as CSSProperties}
                    onClick={() => { if (select(n.id) && !source) inspect(true); }}
                  >
                    <span>
                      {n.icon
                        ? <Icon value={n.icon} />
                        : <Glyph kind={n.type} />}
                    </span>
                    <span className="net-list-name">
                      <b>{n.name.trim() || "Sem título"}</b>
                      <NodeKind node={n} />
                    </span>
                    <AccessLabel node={n} list />
                  </button>
                ))}
                {!list.length && <p className="net-list-empty" role="status">{search.trim() ? "Nenhum nó corresponde à pesquisa." : "Nenhum nó disponível."}</p>}
              </div>
            )}
        </div>
        {inspecting && <button type="button" className="net-sheet-backdrop" aria-label="Fechar detalhes" onClick={() => inspect(false)} />}
        <div ref={detail} className="net-detail" id={mapId + "-detail"} role="region" aria-label="Detalhes da rede">
          <button type="button" className="net-sheet-close" aria-label="Fechar detalhes" title="Arraste para baixo ou toque para fechar"
            onClick={() => inspect(false)}
            onPointerDown={ev => { if (!ev.isPrimary || ev.button !== 0) return; sheetDrag.current = { y: ev.clientY, pointer: ev.pointerId }; ev.currentTarget.setPointerCapture(ev.pointerId); }}
            onPointerMove={ev => { const drag = sheetDrag.current; if (!drag || drag.pointer !== ev.pointerId) return; detail.current?.style.setProperty("--sheet-offset", Math.max(0, ev.clientY - drag.y) + "px"); }}
            onPointerUp={ev => { const drag = sheetDrag.current; if (!drag || drag.pointer !== ev.pointerId) return; sheetDrag.current = null; detail.current?.style.removeProperty("--sheet-offset"); if (ev.clientY - drag.y > 65) inspect(false); }}
            onPointerCancel={() => { sheetDrag.current = null; detail.current?.style.removeProperty("--sheet-offset"); }}
            onLostPointerCapture={() => { sheetDrag.current = null; detail.current?.style.removeProperty("--sheet-offset"); }}>
            <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="m6 9 6 6 6-6"/></svg>
          </button>
          {p
            ? (
              <>
                <div className="net-focus" style={{ "--node": nodeAccent(p) } as CSSProperties}>
                  <span className="net-focus-icon">{editing ? <Picker fallback={<Glyph kind={p.type} />} value={p.icon} set={icon => changeNode(p.id, { icon })} /> : p.icon ? <Icon value={p.icon} /> : <Glyph kind={p.type} />}</span>
                  <div className="net-focus-title"><small>{types[p.type]}</small><strong title={p.name}>{p.name.trim() || "Sem título"}</strong></div>
                  <button type="button" onClick={() => center(p)}>
                    Localizar
                  </button>
                  {editing && <ModulePalette key={p.id} label="Cor do nó" value={p.color} defaultColor={defaultNodeColor(p.type)} onChange={color => changeNode(p.id, { color })} />}
                </div>
                {editing
                  ? (
                    <>
                      <div className="net-section-group net-node-identity">
                        <h4>Identidade</h4>
                        <label>
                          Título do nó<input
                            ref={title}
                            aria-invalid={!p.name.trim()}
                            aria-label="Título do nó"
                            maxLength={160}
                            value={p.name}
                            onChange={(ev) =>
                              changeNode(p.id, { name: ev.target.value })}
                          />
                        </label>
                        <label>
                          Tipo<Select
                            aria-label="Tipo de nó"
                            value={p.type}
                            onChange={(ev) =>
                              changeNode(p.id, {
                                type: ev.target.value as Category,
                              })}
                          >
                            {Object.entries(types).map(([k, v]) => (
                              <option key={k} value={k}>{v}</option>
                            ))}
                          </Select>
                        </label>
                        <label className="sc-check">
                          <input
                            type="checkbox"
                            checked={p.visible}
                            onChange={(ev) =>
                              changeNode(p.id, { visible: ev.target.checked })}
                          />Revelar nó
                        </label>
                      </div>
                      <NodeOptions key={p.id}
                        marks={liveNodes?.find(n => n.id === p.id)?.marks}
                        p={p}
                        patch={(patch) => changeNode(p.id, patch)}
                      />
                      <div className="net-node-actions">
                        <button type="button" onClick={() => add(true)}>
                          Duplicar nó
                        </button>
                        <button className="net-danger" type="button" onClick={() => remove()}>
                          Excluir nó
                        </button>
                      </div>
                    </>
                  )
                  : (
                    <NodeDetail
                      key={p.id}
                      p={p}
                      write={write}
                      director={director}
                      pending={pending}
                    />
                  )}
                {connected.length > 0 && (
                  <div className="net-links">
                    <h4>Conexões <span>{connected.length}</span></h4>
                    {connected.map((l) => {
                      const next = byId.get(
                        l.source === p.id ? l.target : l.source,
                      )!;
                      return (
                        <div key={l.id}>
                          <button
                            type="button"
                            onClick={() => {
                              if (select(next.id)) center(next);
                            }}
                          >
                            <span className="net-connected-icon" style={{ color: nodeAccent(next) }}>{next.icon ? <Icon value={next.icon} /> : <Glyph kind={next.type} />}</span>
                            <span>{next.name}{l.label && <small>{l.label}</small>}</span>
                            {next.visible && next.access &&
                              <span className={"access net-" + next.access} aria-label={captions[next.access]} role="img" title={captions[next.access]}>
                                <AccessIcon access={next.access} />
                              </span>}
                          </button>
                          {editing && (
                            <button
                              type="button"
                              aria-label={"Editar conexão com " + next.name}
                              onClick={() => select(l.id)}
                            >
                              Linha
                            </button>
                          )}
                        </div>
                      );
                    })}
                  </div>
                )}
              </>
            )
            : e
            ? (
              <>
                <div className="net-focus"><div className="net-focus-title"><small>Vínculo</small><strong>Conexão</strong></div>{editing && <ModulePalette key={e.id} label="Cor da linha" value={e.color} defaultColor={DEFAULT_EDGE_COLOR} onChange={color => changeEdge({ color })} />}</div>
                {[e.source, e.target].map((id) => (
                  <button
                    key={id}
                    type="button"
                    onClick={() => {
                      if (select(id)) center(byId.get(id)!);
                    }}
                  >
                    {byId.get(id)?.name}
                  </button>
                ))}
                {editing
                  ? (
                    <>
                      <label>
                        Texto da linha<input
                          aria-label="Texto da linha"
                          value={e.label}
                          maxLength={160}
                          onChange={(ev) =>
                            changeEdge({ label: ev.target.value })}
                        />
                      </label>
                      <button type="button" onClick={() => void remove()}>
                        Desconectar
                      </button>
                    </>
                  )
                  : <p>{e.label}</p>}
              </>
            )
            : <p>Selecione um nó ou uma conexão.</p>}
        </div>
      </div>
    </div>
  );
}
function NodeDetail(
  { p, write, pending, director }: {
    p: Point;
    write?: WriteNode;
    director?: boolean;
    pending: RefObject<"editing" | "saving" | null>;
  },
) {
  const [busy, lock] = useState(false), [error, fail] = useState("");
  async function save(key: string, value = 0) {
    if (!write || busy) return;
    pending.current = "saving";
    lock(true);
    fail("");
    try {
      await write(p, { key, value });
    } catch (e) {
      fail(e instanceof Error ? e.message : "Falha ao atualizar a rede.");
    } finally {
      pending.current = null;
      lock(false);
    }
  }
  return (
    <>
      <div className="net-section-group">
        <h4>Estado</h4>
        {(p.access === "entry" || !p.visible || p.override) && <span className={"access net-" + p.access}>
          {!p.visible ? "Só Diretor" : p.access === "entry" ? captions.entry : "Manual"}
        </span>}
        {p.access !== "entry" && (
          <div className="node-access node-access-buttons" role="group" aria-label="Estado do nó">
            {(["hacked", "available", "locked"] as const).map((a) => (
              <button type="button" key={a} data-access={a} aria-pressed={p.access === a}
                disabled={!write || busy || (!director && (a !== "hacked" || p.access === "locked"))}
                title={p.access === a && director ? "Voltar ao acesso automático" : captions[a]}
                onClick={() => save(p.access === a ? "auto" : a)}>
                <AccessIcon access={a} />
                <span>{captions[a]}</span>
              </button>
            ))}
          </div>
        )}
        {p.type === "ice" && (
          <button type="button" className="ice-alert-toggle" role="switch"
            aria-label="Alerta" aria-checked={!!p.marks?.alert}
            disabled={!write || busy} onClick={() => save("alert", Number(!p.marks?.alert))}>
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" aria-hidden="true"><path d="M12 3 2 21h20L12 3Z"/><path d="M12 9v5m0 3v1"/></svg>
            <span>Alerta <small>{p.marks?.alert ? "Ativo" : "Inativo"}</small></span>
            <span className="ice-alert-switch" aria-hidden="true"/>
          </button>
        )}
      </div>
      {notes(p) && <div className="net-section-group"><h4>Descrição</h4><div className="net-description"><RichTextView value={notes(p)} /></div></div>}
      {(p.defense || (p.type === "ice" && p.attack) || p.type === "ice" || !!p.controls?.length) && (
        <div className="net-section-group">
          <h4>Mecânica</h4>
          <NodeFacts p={p} />
          <NodeMeters p={p} set={write && !busy ? save : undefined} />
        </div>
      )}
      {error && <p role="alert">{error}</p>}
    </>
  );
}
