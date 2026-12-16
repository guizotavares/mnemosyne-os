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
  BaseEdge,
  ConnectionMode,
  type Edge,
  EdgeLabelRenderer,
  type EdgeProps,
  getStraightPath,
  Handle,
  type Node,
  type NodeProps,
  Position,
  ReactFlow,
  ReactFlowProvider,
  useReactFlow,
} from "@xyflow/react";
import "@xyflow/react/dist/style.css";
import "./network.css";
import {
  captions,
  type Category,
  type Graph,
  type Link,
  type Point,
  point,
  searchNodes,
  types,
  type WriteNode,
} from "./networkModel";

const W = 206, H = 156;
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
  { p: Point; highlight: boolean; origin: boolean },
  "station"
>;
type MapEdge = Edge<{ e: Link; highlight: boolean; pick?: () => void }, "wire">;
const Station = memo(
  function Station({ data, isConnectable }: NodeProps<MapNode>) {
    const { p, highlight, origin } = data;
    return (
      <div
        className={"station " + (highlight ? "focus " : "") +
          (origin ? "origin " : "") + (p.visible ? "" : "private")}
        style={{
          "--node": p.visible && p.access === "locked" ? "#a0a1ac" : p.color,
        } as CSSProperties}
        title={[p.name, p.defense, p.description, p.effect, p.status].filter(
          Boolean,
        ).join(" · ")}
      >
        <div>
          <Glyph kind={p.type} />
          {p.name !== types[p.type] && <small>{types[p.type]}</small>}
        </div>
        <b>{p.name.trim() || "Sem título"}</b>
        <section className="node-info nowheel nodrag">
          {p.defense && <div>Defesa · {p.defense}</div>}
          {p.type === "ice" && (
            <>
              {p.attack && <div>Ataque · {p.attack}</div>}
              {p.breath && <div>Fôlego · {p.breath}</div>}
            </>
          )}
          {p.description && <div>{p.description}</div>}
          {p.effect && <div>Efeito · {p.effect}</div>}
          {p.status && <div>Estado · {p.status}</div>}
        </section>
        <span className={"access net-" + p.access}>
          {p.visible && p.access === "locked" && (
            <svg
              aria-hidden="true"
              viewBox="0 0 16 16"
              width="14"
              height="14"
              stroke="currentColor"
              fill="none"
            >
              <rect x="3" y="7" width="10" height="8" />
              <path d="M5 7V4a3 3 0 0 1 6 0v3" />
            </svg>
          )}
          {!p.visible
            ? "Só Diretor"
            : p.access
            ? captions[p.access]
            : "Visível"}
        </span>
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
  const { e, highlight } = props.data!;
  const [path, x, y] = getStraightPath(props);
  return (
    <>
      <BaseEdge
        path={path}
        interactionWidth={22}
        style={{
          stroke: e.color,
          strokeWidth: highlight ? 4 : 2.4,
          filter: highlight
            ? "drop-shadow(0 0 4px " + e.color + ")"
            : undefined,
        }}
      />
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
type Props = { graph: Graph; update?: (g: Graph) => void; write?: WriteNode };
export default function Network(props: Props) {
  return (
    <ReactFlowProvider>
      <Board {...props} />
    </ReactFlowProvider>
  );
}
function Board({ graph, update, write }: Props) {
  const { nodes, edges } = graph, editing = !!update;
  const mapId = useId();
  const flow = useReactFlow<MapNode, MapEdge>();
  const [chosen, pick] = useState(nodes[0]?.id ?? ""),
    [source, link] = useState(""),
    [search, filter] = useState("");
  const [mode, display] = useState<"map" | "list">("map"),
    [expanded, expand] = useState(false);
  const [category, template] = useState<Category>("node");
  const [moving, move] = useState<{ id: string; x: number; y: number } | null>(
    null,
  );
  const [hint, say] = useState("");
  const detail = useRef<HTMLDivElement>(null);
  const title = useRef<HTMLInputElement>(null);
  const pending = useRef<"editing" | "saving" | null>(null);
  const untitled = editing && nodes.find((n) => !n.name.trim());
  function fixTitle() {
    if (!untitled) return;
    pick(untitled.id);
    link("");
    say("");
    center(untitled);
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
  function fit() {
    void flow.fitView({ padding: "6%", duration, maxZoom: 1.12 });
  }
  useEffect(() => {
    if (!expanded) return;
    const close = (e: KeyboardEvent) => {
      if (e.key === "Escape") expand(false);
    };
    window.addEventListener("keydown", close);
    return () => {
      window.removeEventListener("keydown", close);
    };
  }, [expanded]);
  function center(n: Point) {
    display("map");
    requestAnimationFrame(() =>
      requestAnimationFrame(() =>
        void flow.setCenter(n.x + W / 2, n.y + H / 2, { zoom: 1, duration })
      )
    );
  }
  function connect(a: string, b: string) {
    link("");
    if (!editing || a === b || !byId.has(a) || !byId.has(b)) return;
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
      color: "#9785cb",
      label: "",
      id: crypto.randomUUID(),
    };
    update!({ nodes, edges: [...edges, edge] });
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
  function add(copy = false) {
    const from = copy && p ? p : undefined;
    const anchor = p ?? byId.get(e?.target ?? "") ?? nodes.at(-1);
    const x = anchor ? anchor.x + 288 : 0;
    let y = anchor?.y ?? 0;
    const column = nodes.filter((n) => Math.abs(n.x - x) < W + 20);
    while (column.some((n) => Math.abs(n.y - y) < H + 20)) y += H + 24;
    const n = from
      ? {
        ...from,
        x,
        y,
        id: crypto.randomUUID(),
        name: (from.name + " · Cópia").slice(0, 160),
      }
      : point(category, x, y);
    update!({ nodes: [...nodes, n], edges });
    pick(n.id);
    link("");
    say("");
    center(n);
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
  function remove() {
    if (
      !confirm(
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
  const mapNodes: MapNode[] = useMemo(() =>
    nodes.map((n) => ({
      id: n.id,
      type: "station",
      position: moving?.id === n.id
        ? { x: moving.x, y: moving.y }
        : { x: n.x, y: n.y },
      width: W,
      height: H,
      data: { p: n, highlight: n.id === chosen, origin: n.id === source },
      ariaLabel: (n.name.trim() || "Sem título") +
        (n.access ? ", " + captions[n.access] : ""),
      selected: n.id === chosen,
    })), [nodes, chosen, source, moving]);
  const mapEdges: MapEdge[] = useMemo(() =>
    edges.map((edge) => {
      const a = byId.get(edge.source)!, b = byId.get(edge.target)!;
      const dx = b.x - a.x, dy = b.y - a.y;
      const dirs = Math.abs(dx) > Math.abs(dy) * 1.4
        ? (dx > 0 ? ["right", "left"] : ["left", "right"])
        : (dy > 0 ? ["bottom", "top"] : ["top", "bottom"]);
      return {
        id: edge.id,
        source: a.id,
        target: b.id,
        sourceHandle: dirs[0],
        targetHandle: dirs[1],
        type: "wire",
        data: {
          e: edge,
          highlight: edge.id === chosen,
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
  const selected = nodes.find((n) => n.id === source);
  return (
    <div
      className={"net-map " + (expanded ? "net-full" : "")}
      onKeyDown={(event) => {
        // Os campos da rede ficam dentro do formulário de cena.
        if (
          event.key === "Enter" && event.target instanceof HTMLInputElement &&
          ["search", "text"].includes(event.target.type)
        ) {
          event.preventDefault();
          if (event.target.type === "search" && list.length === 1) {
            select(list[0].id);
          }
        }
      }}
    >
      <div className="net-bar">
        <div>
          <button
            type="button"
            aria-pressed={mode === "map"}
            onClick={() => display("map")}
          >
            Mapa
          </button>
          <button
            type="button"
            aria-pressed={mode === "list"}
            onClick={() => display("list")}
          >
            Lista · {nodes.length}
          </button>
        </div>
        <button type="button" onClick={() => expand(!expanded)}>
          {expanded ? "Recolher" : "Ampliar"}
        </button>
      </div>
      {editing && (
        <div className="net-tools">
          <select
            aria-label="Modelo de nó"
            value={category}
            onChange={(ev) => template(ev.target.value as Category)}
          >
            {Object.entries(types).map(([k, v]) => (
              <option key={k} value={k}>{v}</option>
            ))}
          </select>
          <button className="accent" type="button" onClick={() => add()}>
            + Nó
          </button>
          <button
            type="button"
            aria-pressed={!!source}
            disabled={!p && !source}
            onClick={() => {
              link(source ? "" : chosen);
              say("");
            }}
          >
            {source ? "Cancelar" : "Conectar"}
          </button>
        </div>
      )}
      {untitled && (
        <div className="net-hint" role="alert">
          Há um nó sem título.{" "}
          <button type="button" onClick={fixTitle}>Corrigir título</button>
        </div>
      )}
      {editing && !selected && !untitled && (
        <p className="net-guide">
          {nodes.some((n) => n.visible && n.type === "entry")
            ? "A Entrada e os nós hackeados liberam os vizinhos diretos. Selecione uma linha para editar a cor e o texto."
            : "Sem Entrada visível, a equipe não tem por onde começar."}
        </p>
      )}
      {selected && (
        <p className="net-hint">
          De {selected.name} · selecione o outro nó no mapa ou na lista.
        </p>
      )}
      {hint && <p className="net-hint">{hint}</p>}
      <div className="net-body">
        <div className="net-view">
          {mode === "map"
            ? (
              <div className="flow-frame">
                <ReactFlow<MapNode, MapEdge>
                  id={mapId}
                  nodes={mapNodes}
                  edges={mapEdges}
                  nodeTypes={nodeTypes}
                  edgeTypes={edgeTypes}
                  elevateEdgesOnSelect={false}
                  nodesDraggable={editing}
                  nodesConnectable={editing}
                  connectionMode={ConnectionMode.Loose}
                  onConnect={(c) => connect(c.source, c.target)}
                  onNodeClick={(_, n) => select(n.id)}
                  onEdgeClick={(_, l) => select(l.id)}
                  onNodeDrag={(_, n) => move({ id: n.id, ...n.position })}
                  onNodeDragStop={(_, n) => {
                    move(null);
                    changeNode(n.id, {
                      x: Math.round(n.position.x),
                      y: Math.round(n.position.y),
                    });
                  }}
                  onNodeDoubleClick={(_, n) => center(byId.get(n.id)!)}
                  zoomOnDoubleClick={false}
                  snapToGrid
                  snapGrid={[16, 16]}
                  deleteKeyCode={null}
                  minZoom={.001}
                  maxZoom={2.2}
                  onlyRenderVisibleElements={nodes.length > 75}
                  fitView
                  fitViewOptions={{ padding: "6%", maxZoom: 1.06 }}
                >
                  <Background gap={22} size={1.3} color="#3d3853" />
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
                    onClick={() => flow.zoomOut({ duration })}
                  >
                    −
                  </button>
                  <button
                    type="button"
                    aria-label="Aproximar mapa"
                    onClick={() => flow.zoomIn({ duration })}
                  >
                    +
                  </button>
                  <button type="button" onClick={fit}>Enquadrar</button>
                </div>
              </div>
            )
            : (
              <div className="net-list">
                <input
                  type="search"
                  placeholder="Buscar nó ou estado"
                  aria-label="Buscar nó"
                  value={search}
                  onChange={(ev) => filter(ev.target.value)}
                />
                {list.map((n) => (
                  <button
                    key={n.id}
                    type="button"
                    aria-pressed={n.id === chosen}
                    onClick={() => select(n.id)}
                  >
                    <span style={{ color: n.color }}>
                      <Glyph kind={n.type} />
                    </span>
                    <b>{n.name.trim() || "Sem título"}</b>
                    <span className={"access net-" + n.access}>
                      {!n.visible
                        ? "Privado"
                        : n.access
                        ? captions[n.access]
                        : types[n.type]}
                    </span>
                  </button>
                ))}
                {!list.length && <p>Nenhum nó encontrado.</p>}
              </div>
            )}
        </div>
        <div ref={detail} className="net-detail">
          {p
            ? (
              <>
                <div className="net-focus">
                  <Glyph kind={p.type} />
                  <strong>{p.name.trim() || "Sem título"}</strong>
                  <button type="button" onClick={() => center(p)}>
                    Localizar
                  </button>
                </div>
                {editing
                  ? (
                    <>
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
                        Tipo<select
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
                        </select>
                      </label>
                      <Color
                        title="Cor do nó"
                        value={p.color}
                        set={(color) => changeNode(p.id, { color })}
                      />
                      <label className="sc-check">
                        <input
                          type="checkbox"
                          checked={p.visible}
                          onChange={(ev) =>
                            changeNode(p.id, { visible: ev.target.checked })}
                        />Revelar nó
                      </label>
                      {p.type === "ice" &&
                        (["attack", "breath"] as const).map((k) => (
                          <label key={k}>
                            {k === "attack" ? "Ataque do ICE" : "Fôlego do ICE"}
                            <input
                              value={p[k] ?? ""}
                              maxLength={4000}
                              onChange={(e) =>
                                changeNode(p.id, { [k]: e.target.value })}
                            />
                          </label>
                        ))}
                      {(["defense", "status", "description", "effect"] as const)
                        .map((k, i) => (
                          <label key={k}>
                            {[
                              "Defesa do nó",
                              "Estado inicial do nó",
                              "Descrição do nó",
                              "Efeito",
                            ][i]}
                            <textarea
                              rows={i < 2 ? 1 : 2}
                              maxLength={4000}
                              value={p[k] ?? ""}
                              onChange={(ev) =>
                                changeNode(p.id, { [k]: ev.target.value })}
                            />
                          </label>
                        ))}
                      <div className="net-bar">
                        <button type="button" onClick={() => add(true)}>
                          Duplicar nó
                        </button>
                        <button type="button" onClick={remove}>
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
                      pending={pending}
                    />
                  )}
                {connected.length > 0 && (
                  <div className="net-links">
                    <small>Conexões</small>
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
                            <i style={{ background: l.color }} />
                            {next.name}
                            {l.label && <small>{l.label}</small>}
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
                <strong>Conexão</strong>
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
                      <Color
                        title="Cor da linha"
                        value={e.color}
                        set={(color) => changeEdge({ color })}
                      />
                      <button type="button" onClick={remove}>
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
function Color(
  { title, value, set }: {
    title: string;
    value: string;
    set: (v: string) => void;
  },
) {
  return (
    <label className="net-color">
      {title}
      <input
        aria-label={title}
        type="color"
        value={value}
        onChange={(ev) => set(ev.target.value)}
      />
    </label>
  );
}
function NodeDetail({ p, write, pending }: {
  p: Point;
  write?: WriteNode;
  pending: RefObject<"editing" | "saving" | null>;
}) {
  const [draft, set] = useState<{ text: string; version: number }>(),
    [busy, lock] = useState(false),
    [error, fail] = useState("");
  useEffect(() => {
    pending.current = busy ? "saving" : draft ? "editing" : null;
    return () => {
      pending.current = null;
    };
  }, [pending, busy, draft]);
  async function save(action: { hacked: boolean } | { status: string }) {
    if (!write || busy) return;
    lock(true);
    fail("");
    try {
      await write(p, action);
      set(undefined);
    } catch (e) {
      fail(e instanceof Error ? e.message : "Falha ao atualizar a rede.");
    } finally {
      lock(false);
    }
  }
  return (
    <>
      <div className={"access net-" + p.access}>
        {captions[p.access!]}
        {!p.visible ? " · Só Diretor" : ""}
      </div>
      {p.type === "ice" && (
        <>
          {p.attack && <p>Ataque · {p.attack}</p>}
          {p.breath && <p>Fôlego · {p.breath}</p>}
        </>
      )}
      {p.defense && <p>Defesa · {p.defense}</p>}
      {write && p.access !== "entry" && (
        <button
          type="button"
          className="accent"
          disabled={busy || !!draft || p.access === "locked"}
          onClick={() => save({ hacked: p.access !== "hacked" })}
        >
          {p.access === "hacked"
            ? "Desfazer marcação"
            : p.access === "locked"
            ? "Nó bloqueado"
            : "Marcar como hackeado"}
        </button>
      )}
      {p.description && <p>{p.description}</p>}
      {p.effect && (
        <div>
          <small>Efeito</small>
          <p>{p.effect}</p>
        </div>
      )}
      {write
        ? (
          <>
            <label>
              Estado do nó<textarea
                aria-label="Estado do nó"
                readOnly={busy}
                rows={2}
                value={draft?.text ?? p.status ?? ""}
                maxLength={4000}
                onChange={(e) =>
                  set({
                    text: e.target.value,
                    version: draft?.version ?? p.version!,
                  })}
              />
            </label>
            {draft && (
              <>
                {draft.version !== p.version && (
                  <p role="alert">
                    O estado mudou para{" "}
                    {p.status || "—"}. Confira antes de substituir.
                  </p>
                )}
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => save({ status: draft.text })}
                >
                  {draft.version === p.version
                    ? "Salvar estado"
                    : "Substituir estado"}
                </button>
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => {
                    set(undefined);
                    fail("");
                  }}
                >
                  Cancelar
                </button>
              </>
            )}
          </>
        )
        : p.status && <p>Estado · {p.status}</p>}
      {error && <p role="alert">{error}</p>}
    </>
  );
}
