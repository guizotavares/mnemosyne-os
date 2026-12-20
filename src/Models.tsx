import { Icon, Picker } from "./Icons";
import { ModulePalette, paletteStyle } from "./ui/ModulePalette";
import { Select } from "./ui/Select";
import { useEffect, useRef, useState } from "react";
import { db } from "./api";
import { Panel } from "./Panel";
import type { Module } from "./Scenes";
import { instance, modelDraft, moduleDefaultColor } from "./moduleInstance";
import { UiIcon } from "./ui/UiIcon";
import { confirmAction } from "./confirmAction";
import { abilityModelChoices, type EnemyAbility } from "./enemyAbilities";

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
type FolderStyle = { icon?: string; color?: string };
type Catalog = { folders: string[]; tags: string[]; folderStyles?: Record<string, FolderStyle> };
type Metadata = Pick<Model, "name" | "folder" | "tags"> & { identity?: { icon?: string; color?: string } };
const searchKey = (value: string) => value.normalize("NFD").replace(/[\u0300-\u036f]/g, "").trim().toLowerCase();
const keyOf = (value: string | null | undefined) => (value ?? "").trim().toLowerCase();
function unique(values: string[]) {
  const names = new Map<string, string>();
  for (const value of values) {
    const key = keyOf(value);
    if (key && !names.has(key)) names.set(key, value.trim());
  }
  return [...names.values()];
}
const tagList = (tags: string) => unique((tags || "").split(","));
const alpha = (a: string, b: string) => a.localeCompare(b, "pt-BR");

function ModelForm({ initial, catalog, busy, save, actions, item }: {
  initial: Metadata;
  catalog: Catalog;
  busy: boolean;
  save: (values: Metadata) => void;
  actions?: React.ReactNode;
  item?: Module;
}) {
  const [icon, setIcon] = useState(item?.icon || "");
  const [color, setColor] = useState(item?.color || "");
  const [folder, setFolder] = useState(initial.folder || "");
  const [tags, setTags] = useState(() => tagList(initial.tags));
  const [input, setInput] = useState("");
  const [error, setError] = useState("");
  const matches = (value: string, term: string) => searchKey(value).includes(searchKey(term));
  function addTags(values: string[]) {
    setTags((current) => unique([...current, ...values]));
    setInput("");
  }
  return (
    <form className="model-form" onSubmit={(e) => {
      e.preventDefault();
      e.stopPropagation();
      const name = String(new FormData(e.currentTarget).get("name") || "").trim();
      const allTags = unique([...tags, ...tagList(input)]).join(",");
      if (!name) return setError("Preencha o nome do modelo.");
      if (allTags.length > 500) return setError("Use até 500 caracteres nas etiquetas.");
      setError("");
      save({ name, folder: folder.trim(), tags: allTags, ...(item ? { identity: { icon, color } } : {}) });
    }}>
      {item && <div className="model-identity-tools"><span>Identidade visual</span><Picker value={icon} set={setIcon} /><ModulePalette value={color} defaultColor={moduleDefaultColor[item.kind]} onChange={setColor} onReset={() => setColor(item.kind === "counter" ? moduleDefaultColor.counter : "")} /></div>}
      <label>Nome<input name="name" maxLength={160} required defaultValue={initial.name} /></label>
      <label>Pasta<input maxLength={100} value={folder} placeholder="Sem pasta"
        onChange={(e) => setFolder(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === "Enter" && !e.nativeEvent.isComposing) {
            e.preventDefault();
            setFolder(folder.trim());
          }
        }} /></label>
      <div className="model-chips model-suggestions" role="group" aria-label="Pastas sugeridas">
        {catalog.folders.filter((f) => matches(f, folder) || keyOf(folder) === keyOf(initial.folder)).map((f) => (
          <button key={f} type="button" aria-pressed={keyOf(f) === keyOf(folder)}
            onClick={() => setFolder(f)}>{f}</button>
        ))}
      </div>
      <label>Etiquetas<input value={input} placeholder="Adicionar etiqueta"
        onChange={(e) => {
          const parts = e.target.value.split(",");
          const last = parts.pop()!;
          if (parts.length) addTags(parts);
          setInput(last);
        }}
        onKeyDown={(e) => {
          if (e.key === "Enter" && !e.nativeEvent.isComposing) {
            e.preventDefault();
            addTags(tagList(input));
          }
        }} /></label>
      <div className="model-chips selected-tags">
        {tags.map((tag) => <button key={tag} type="button" aria-label={"Remover etiqueta " + tag}
          onClick={() => setTags(tags.filter((t) => t !== tag))}>{tag} ×</button>)}
      </div>
      <div className="model-chips model-suggestions" role="group" aria-label="Etiquetas sugeridas">
        {catalog.tags.filter((tag) => matches(tag, input) && !tags.some((t) => keyOf(t) === keyOf(tag)))
          .map((tag) => <button key={tag} type="button" onClick={() => addTags([tag])}>{tag}</button>)}
      </div>
      {error && <p role="alert">{error}</p>}
      <div className="model-form-actions">{actions}<button type="submit" className="accent" disabled={busy}>Salvar modelo</button></div>
    </form>
  );
}

function Organize({ children, name }: { children: React.ReactNode; name: string }) {
  const [open, setOpen] = useState(false);
  return (
    <details className="organize-model" onToggle={(e) => setOpen(e.currentTarget.open)}>
      <summary aria-label={"Organizar · " + name} title="Organizar">{open ? "×" : "⋯"}</summary>
      {open && children}
    </details>
  );
}

type ModelEditorProps = {
  module: Module;
  busy: boolean;
  error: string;
  close: () => void;
  patch: (value: Partial<Module>) => void;
  submit: () => void;
};

type ModelBrowserProps = {
  close: () => void;
  titles: Record<string, string>;
} & ({
  renderEditor: (props: ModelEditorProps) => React.ReactNode;
  target?: "enemy" | "net";
  insert: (m: Module) => void;
  source?: Module;
  pickAbility?: never;
} | {
  source: Module;
  renderEditor?: never;
  target?: never;
  insert?: never;
  pickAbility?: never;
} | {
  pickAbility: { special: boolean; insert: (ability: EnemyAbility) => void };
  renderEditor?: never;
  target?: never;
  insert?: never;
  source?: never;
});

export function Models({ insert, close, titles, source, target, renderEditor, pickAbility }: ModelBrowserProps) {
  const [items, list] = useState<Model[]>([]);
  const [catalog, setCatalog] = useState<Catalog>({ folders: [], tags: [] });
  const [filter, type] = useState(""), [search, query] = useState("");
  const [archive, show] = useState(false), [order, sort] = useState("");
  const [tag, setTag] = useState("");
  const [busy, lock] = useState(true), [error, warn] = useState("");
  const [editingFolder, setEditingFolder] = useState<string | null>(null);
  const folderWrites = useRef(Promise.resolve());
  const mounted = useRef(false);
  useEffect(() => {
    mounted.current = true;
    return () => { mounted.current = false; };
  }, []);
  const [attempt, retry] = useState(0);
  const [editing, setEditing] = useState<{ model: Model; item: Module; dirty: boolean }>();
  useEffect(() => {
    let active = true;
    lock(true);
    warn("");
    async function load() {
      try {
        const [terms, models] = await Promise.all([
          db!.rpc("model_catalog").abortSignal(AbortSignal.timeout(20000)),
          source ? null : db!.rpc("models").abortSignal(AbortSignal.timeout(20000)),
        ]);
        if (!active) return;
        if (terms.error || models?.error) warn("Não foi possível carregar a biblioteca.");
        if (terms.data) setCatalog(terms.data);
        if (models?.data) list(models.data);
      } catch {
        if (active) warn("Não foi possível carregar a biblioteca.");
      } finally {
        if (active) lock(false);
      }
    }
    void load();
    return () => { active = false; };
  }, [source, attempt]);

  async function run(action: "use" | "edit" | "add" | "edit_item", data: Partial<Model> & Pick<Metadata, "identity">) {
    lock(true);
    warn("");
    let result;
    try {
      result = await db!.rpc("models", { p_action: action, p_data: data })
        .abortSignal(AbortSignal.timeout(20000));
    } catch {
      warn("Não foi possível concluir a ação. Tente novamente.");
      return false;
    } finally {
      lock(false);
    }
    if (result.error) {
      warn(result.error.code === "40001"
        ? "Modelo alterado em outra janela. Atualize a biblioteca."
        : "Não foi possível concluir a ação. Confira os campos do modelo.");
      return false;
    }
    list(result.data);
    if (data.folder || data.tags) {
      setCatalog((previous) => ({
        ...previous,
        folders: unique([...previous.folders, data.folder || ""]),
        tags: unique([...previous.tags, ...tagList(data.tags || "")]),
      }));
    }
    return true;
  }
  async function styleFolder(folder: string, field: "icon" | "color", value: string | null) {
    warn("");
    folderWrites.current = folderWrites.current.catch(() => {}).then(async () => {
      const result = await db!.rpc("set_model_folder_style", { p_name: folder, p_field: field, p_value: value });
      if (result.error) warn("Não foi possível personalizar a pasta.");
      else setCatalog(result.data);
    });
    await folderWrites.current;
  }
  function edit(m: Model, changes: Partial<Model> & Pick<Metadata, "identity">) {
    const { id, version, name, folder, tags, favorite, archived } = m;
    return run("edit", { id, version, name, folder, tags, favorite, archived, ...changes });
  }
  const folders = unique([...catalog.folders, ...items.map((m) => m.folder || "")]).sort(alpha);
  const tags = unique([...catalog.tags, ...items.flatMap((m) => tagList(m.tags))]).sort(alpha);
  const abilityOptions = pickAbility
    ? new Map(items.map(m => [m.id, abilityModelChoices(m.item, pickAbility.special)]))
    : undefined;
  const selected = items.filter((m) =>
    archive === m.archived &&
    (!abilityOptions || !!abilityOptions.get(m.id)?.length) &&
    (!target || (target === "enemy"
      ? m.item.kind === "enemy" && m.item.abilities?.length
      : (m.item.kind === "enemy" && !m.item.fragment) || (m.item.kind === "net" && m.item.nodes?.some(n => n.type === "ice")))) &&
    (!filter || filter === (m.item.fragment ?? m.item.kind)) &&
    (!tag || tagList(m.tags).some((t) => keyOf(t) === tag)) &&
    searchKey(search).split(/\s+/).every(term => searchKey([m.name, m.folder, m.tags, titles[m.item.kind] || "", ...(abilityOptions?.get(m.id)?.map(a => a.name) ?? [])].join(" ")).includes(term))
  );
  if (!order) selected.sort((a, b) => Number(b.favorite) - Number(a.favorite) || alpha(a.name, b.name));
  if (order === "name") selected.sort((a, b) => alpha(a.name, b.name));
  if (order === "used") selected.sort((a, b) => (b.used ?? "").localeCompare(a.used ?? ""));
  const groups = new Map<string, Model[]>();
  for (const m of selected) {
    const key = keyOf(m.folder || "");
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key)!.push(m);
  }
  const [collapsed, setCollapsed] = useState<Set<string>>(new Set());
  const filtering = Boolean(search.trim() || filter || tag);
  const visibleFolders = [...groups.keys()];
  const allCollapsed = visibleFolders.length > 0 && visibleFolders.every(key => collapsed.has(key));
  if (editing && renderEditor) return renderEditor({
    module: editing.item,
    busy,
    error,
    close: () => {
      if (busy) return;
      void (async () => {
        if (!editing.dirty || await confirmAction("Descartar alterações sem salvar?")) {
          warn("");
          setEditing(undefined);
        }
      })();
    },
    patch: (value) => setEditing(current => current ? {
      ...current, item: { ...current.item, ...value }, dirty: true,
    } : current),
    submit: () => {
      if (busy) return;
      void (async () => {
        const { model, item } = editing;
        if (await run("edit_item", { id: model.id, version: model.version, item })) setEditing(undefined);
      })();
    },
  });
  return (
    <Panel title={pickAbility ? (pickAbility.special ? "Adicionar ação do modelo" : "Adicionar vantagem do modelo") : source ? "Salvar modelo" : "Biblioteca de modelos"} close={close}>
      <div className="workbench model-library">
        {error && <p role="alert">{error} <button type="button" disabled={busy}
          onClick={() => retry(attempt + 1)}>Atualizar biblioteca</button></p>}
        {source ? (
          <ModelForm initial={{ name: source.name, folder: "", tags: "" }} catalog={{ folders, tags }}
            busy={busy} save={async (values) => {
              if (await run("add", { id: crypto.randomUUID(), item: instance(source), ...values })) close();
            }} />
        ) : (
          <>
            <input type="search" placeholder="Nome, pasta ou etiqueta" aria-label="Buscar modelos"
              value={search} onChange={(e) => query(e.target.value)} />
            <div className="model-filters">
              {!pickAbility && <Select aria-label="Tipo de modelo" value={filter} onChange={(e) => type(e.target.value)}>
                <option value="">Todos os tipos</option>
                <option value="ability">Capacidades · Vantagens e ações</option>
                <option value="ice">Black ICE</option>
                {Object.entries(titles).map(([k, n]) => <option key={k} value={k}>{n}</option>)}
              </Select>}
              <Select aria-label="Ordenar" value={order} onChange={(e) => sort(e.target.value)}>
                <option value="">Favoritos primeiro</option>
                <option value="used">Últimos utilizados</option>
                <option value="name">Nome</option>
              </Select>
              {!pickAbility && <button type="button" className="archive-toggle" aria-pressed={archive}
                onClick={() => show(!archive)}>Arquivados</button>}
            </div>
            <div className="model-chips" role="group" aria-label="Filtrar por etiqueta">
              {tags.map((t) => <button key={t} type="button" aria-pressed={tag === keyOf(t)}
                onClick={() => setTag(tag === keyOf(t) ? "" : keyOf(t))}>{t}</button>)}
            </div>
            <div className="model-results"><span aria-live="polite">{busy ? "Carregando…" : `${selected.length} ${selected.length === 1 ? "modelo" : "modelos"}`}</span><div className="model-results-actions">{filtering && <button type="button" onClick={() => { query(""); type(""); setTag(""); }}>Limpar filtros</button>}{visibleFolders.length > 0 && !filtering && <button type="button" onClick={() => setCollapsed(previous => { const next = new Set(previous); visibleFolders.forEach(key => allCollapsed ? next.delete(key) : next.add(key)); return next; })}>{allCollapsed ? "Expandir tudo" : "Recolher tudo"}</button>}</div></div>
            {!busy && !error && !selected.length && <p>Nenhum modelo encontrado.</p>}
            {[...folders, ""].map((folder) => {
              const key = keyOf(folder), models = groups.get(key);
              if (!models) return null;
              const style = catalog.folderStyles?.[key];
              const folded = !filtering && collapsed.has(key);
              return (
                <section key={key} className="model-folder">
                  <div className="model-folder-head" style={paletteStyle(style?.color)}><h3><button type="button" aria-expanded={!folded} aria-disabled={filtering} onClick={() => {
                    if (filtering) return;
                    const next = new Set(collapsed);
                    if (next.has(key)) next.delete(key);
                    else next.add(key);
                    setCollapsed(next);
                  }}>
                    {style?.icon ? <Icon value={style.icon} /> : <svg aria-hidden="true" width="18" height="18" viewBox="0 0 24 24"
                      fill="none" stroke="currentColor" strokeWidth="1.6">
                      <path d="M3 6h7l2 3h9v11H3z" />
                    </svg>}<span>{folder || "Sem pasta"}</span>
                    <small>{models.length}</small><span aria-hidden="true">{folded ? "▶" : "▼"}</span>
                  </button></h3>{folder && !pickAbility && <button type="button" className="model-folder-settings" aria-label={"Personalizar pasta · " + folder} title="Personalizar pasta" onClick={() => setEditingFolder(folder)}>⋯</button>}</div>
                  {!folded && models.map((m) => (
                    <article className={"model-card" + (pickAbility && abilityOptions?.get(m.id)?.length === 1 ? " model-single-choice" : "")} key={m.id}>
                      <div className="model-card-heading" style={paletteStyle(m.item.color)}><span className="model-item-icon">{m.item.icon ? <Icon value={m.item.icon} /> : <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" aria-hidden="true"><path d="M5 3h10l4 4v14H5zM15 3v5h4M8 12h8M8 16h8" /></svg>}</span><div className="model-card-label"><strong title={m.name}>{m.name}</strong><small>{[m.item.fragment === "ice" ? "Black ICE" : m.item.fragment === "ability" ? (m.item.abilities?.length === 1 && m.item.abilities[0].cost !== undefined ? "Ação especial" : "Capacidade") : titles[m.item.kind], ...tagList(m.tags)].join(" · ")}</small></div>
                        {!pickAbility && <button type="button" disabled={busy || m.item.kind === "companion"} className="model-edit-module" aria-label={"Editar módulo · " + m.name} title="Editar módulo" onClick={() => {
                          warn("");
                          setEditing({ model: m, item: modelDraft(m.item), dirty: false });
                        }}><UiIcon name="pencil" /></button>}
                        <button type="button" disabled={busy} aria-label={"Favorito · " + m.name}
                          aria-pressed={m.favorite} onClick={() => edit(m, { favorite: !m.favorite })}>
                          {m.favorite ? "★" : "☆"}
                        </button>
                      </div>
                      {pickAbility ? (
                        <div className="model-ability-choices">
                          {abilityOptions?.get(m.id)?.map((ability, i) =>
                            <button key={i} type="button" className="use-model model-pick-action" disabled={busy}
                              title={"Adicionar · " + ability.name}
                              onClick={async () => {
                                if (await run("use", { id: m.id }) && mounted.current) {
                                  pickAbility.insert(ability);
                                  close();
                                }
                              }} aria-label={"Adicionar · " + ability.name}>
                              <UiIcon name="plus" />{abilityOptions?.get(m.id)?.length !== 1 && <span>{ability.name}</span>}
                            </button>)}
                        </div>
                      ) : !target && m.item.fragment === "ability" ? (
                        <small>Use em “Do modelo” no editor de capacidades</small>
                      ) : (
                        <button type="button" className="accent use-model" disabled={busy} onClick={async () => {
                          if (await run("use", { id: m.id })) {
                            insert?.(instance(m.item));
                            close();
                          }
                        }} aria-label={"Usar modelo · " + m.name}>Usar</button>
                      )}
                      {!pickAbility && <Organize name={m.name}>

                        <ModelForm key={m.version} initial={m} item={m.item} catalog={{ folders, tags }} busy={busy}
                          save={(values) => void edit(m, values)} actions={<>
                          <button type="button" disabled={busy} onClick={() => run("add", {
                            id: crypto.randomUUID(), folder: m.folder, tags: m.tags,
                            name: (m.name + " · Cópia").slice(0, 160), item: instance(m.item),
                          })}>Duplicar</button>
                          <button type="button" disabled={busy} onClick={() => edit(m, { archived: !archive })}>
                            {archive ? "Restaurar" : "Arquivar"}
                          </button>
                        </>} />
                      </Organize>}
                    </article>
                  ))}
                </section>
              );
            })}
          </>
        )}
      </div>
      {editingFolder !== null && <Panel title="Personalizar pasta" className="folder-style-dialog" close={() => setEditingFolder(null)}>
        <div className="folder-style-body">
          <h3 style={paletteStyle(catalog.folderStyles?.[keyOf(editingFolder)]?.color)}>{editingFolder}</h3>
          <div className="folder-style-color"><span>Cor da pasta</span><ModulePalette value={catalog.folderStyles?.[keyOf(editingFolder)]?.color} defaultColor="#b49aef" onChange={v => void styleFolder(editingFolder, "color", v)} onReset={() => void styleFolder(editingFolder, "color", null)} /></div>
          <div className="folder-style-icon"><span>Ícone da pasta</span><Picker value={catalog.folderStyles?.[keyOf(editingFolder)]?.icon} set={v => void styleFolder(editingFolder, "icon", v || null)} /></div>
          {error && <p role="alert">{error}</p>}
          <button type="button" className="accent" onClick={() => setEditingFolder(null)}>Concluir</button>
        </div>
      </Panel>}
    </Panel>
  );
}

