import { useEffect, useState } from "react";
import { db } from "./api";
import { Panel } from "./Panel";
import type { Module } from "./Scenes";
import { cloneGraph, type Graph } from "./networkModel";

type Model = {
  id: string;
  version: number;
  folder: string;
  tags: string;
  name: string;
  used?: string;
  favorite: boolean;
  archived: boolean;
  item: Module;
};
export function instance(m: Module) {
  const copy: Module = {
    ...structuredClone(m),
    id: crypto.randomUUID(),
    allow: {},
    owner: undefined,
    ref: undefined,
    ...(m.kind === "net" ? cloneGraph(m as Graph) : {}),
  };
  return copy;
}
export function Models(
  { insert, close, titles, source, target }: {
    target?: "enemy" | "net";
    insert: (m: Module) => void;
    close: () => void;
    titles: Record<string, string>;
    source?: Module;
  },
) {
  const [items, list] = useState<Model[]>([]),
    [filter, type] = useState(""),
    [search, query] = useState(""),
    [archive, show] = useState(false),
    [order, sort] = useState("");
  const [busy, lock] = useState(false), [error, warn] = useState("");
  async function run(action = "list", data: Partial<Model> = {}) {
    lock(true);
    warn("");
    const result = await db!.rpc("models", { p_action: action, p_data: data });
    if (result.error) {
      warn(
        result.error.code === "40001"
          ? "Modelo alterado. Reabra a biblioteca."
          : "Confira o nome e os campos do modelo.",
      );
    } else {
      list(result.data);
      if (source && action === "add") close();
    }
    lock(false);
  }
  useEffect(() => {
    if (!source) void run();
  }, []);
  function form(m?: Model) {
    return (
      <form
        onSubmit={(e) => {
          e.preventDefault();
          e.stopPropagation();
          const f = new FormData(e.currentTarget);
          const values = {
            name: String(f.get("name")),
            folder: String(f.get("folder")),
            tags: String(f.get("tags")),
          };
          void run(
            m ? "edit" : "add",
            m
              ? { ...m, ...values }
              : { id: crypto.randomUUID(), item: instance(source!), ...values },
          );
        }}
      >
        <label>
          Nome<input
            name="name"
            maxLength={160}
            required
            defaultValue={m?.name ?? source?.name}
          />
        </label>
        <label>
          Pasta<input name="folder" maxLength={100} defaultValue={m?.folder} />
        </label>
        <label>
          Etiquetas<input name="tags" maxLength={500} defaultValue={m?.tags} />
        </label>
        <button type="submit" className="accent" disabled={busy}>
          Salvar modelo
        </button>
      </form>
    );
  }
  const selected = items.filter((m) =>
    archive === m.archived &&
    (!target || m.item.kind === target && (target === "enemy"
          ? m.item.abilities?.length
          : m.item.nodes?.some((n) =>
            n.type === "ice"
          ))) &&
    (!filter || filter === (m.item.fragment ?? m.item.kind)) &&
    [m.name, m.folder, m.tags].join(" ").toLowerCase().includes(
      search.toLowerCase(),
    )
  );
  if (order === "name") selected.sort((a, b) => a.name.localeCompare(b.name));
  if (order === "used") {
    selected.sort((a, b) => (b.used ?? "").localeCompare(a.used ?? ""));
  }
  return (
    <Panel
      title={source ? "Salvar modelo" : "Biblioteca de modelos"}
      close={close}
    >
      <div className="workbench">
        {error && <p role="status">{error}</p>}
        {source ? form() : (
          <>
            <input
              type="search"
              placeholder="Nome, pasta ou etiqueta"
              aria-label="Buscar modelos"
              value={search}
              onChange={(e) => query(e.target.value)}
            />
            <div className="action-grid">
              <select
                aria-label="Tipo de modelo"
                value={filter}
                onChange={(e) => type(e.target.value)}
              >
                <option value="">Todos os tipos</option>
                <option value="ability">Capacidades e vantagens</option>
                <option value="ice">Black ICE</option>
                {Object.entries(titles).map(([k, n]) => (
                  <option key={k} value={k}>{n}</option>
                ))}
              </select>
              <select
                aria-label="Ordenar"
                value={order}
                onChange={(e) => sort(e.target.value)}
              >
                <option value="">Favoritos primeiro</option>
                <option value="used">Últimos utilizados</option>
                <option value="name">Nome</option>
              </select>
            </div>
            <label>
              <input
                type="checkbox"
                checked={archive}
                onChange={(e) => show(e.target.checked)}
              />Arquivados
            </label>
            {!busy && !selected.length && <p>Nenhum modelo encontrado.</p>}
            {selected.map((m) => (
              <section className="record" key={m.id}>
                <strong>{m.name}</strong>
                <small>
                  {[
                    m.item.fragment === "ice"
                      ? "Black ICE"
                      : m.item.fragment === "ability"
                      ? "Capacidade"
                      : titles[m.item.kind],
                    m.folder,
                    m.tags,
                  ].filter(Boolean).join(
                    " · ",
                  )}
                </small>
                <div className="sc-row">
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => {
                      void run("use", { id: m.id });
                      insert(instance(m.item));
                      close();
                    }}
                  >
                    Usar modelo
                  </button>
                  <button
                    type="button"
                    disabled={busy}
                    aria-label="Favorito"
                    aria-pressed={m.favorite}
                    onClick={() => run("edit", { ...m, favorite: !m.favorite })}
                  >
                    {m.favorite ? "★" : "☆"}
                  </button>
                </div>
                <details>
                  <summary>Organizar</summary>
                  {form(m)}
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() =>
                      run("add", {
                        ...m,
                        id: crypto.randomUUID(),
                        name: (m.name + " · Cópia").slice(0, 160),
                        item: instance(m.item),
                      })}
                  >
                    Duplicar
                  </button>
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => run("edit", { ...m, archived: !archive })}
                  >
                    {archive ? "Restaurar" : "Arquivar"}
                  </button>
                </details>
              </section>
            ))}
          </>
        )}
      </div>
    </Panel>
  );
}
