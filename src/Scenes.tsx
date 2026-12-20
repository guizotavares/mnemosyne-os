import { NPCAnatomy } from "./AnatomicalHUD";
import { createPortal } from "react-dom";
import { confirmAction } from "./confirmAction";
import { RichTextEditor } from "./RichTextEditor";
import { RichTextView } from "./RichTextView";
import { usePortraitFlow } from "./usePortraitFlow";
import { usePending } from "./useAppLifecycle";
import { Models } from "./Models";
import { ACTION_COST_MAX, normalizeActionCost } from "./enemyAbilities";
import { instance, moduleContent, moduleDefaultColor } from "./moduleInstance";
import { Upload } from "./Icons";
import { campaign, download, persist, read, tabId } from "./local";
import { Ally, baseTraits, hasVehicle, Traits, VehicleStatus, VehicleTypeIcon } from "./Allies";
import { Panel } from "./Panel";
import type { Card as RecordData, Store } from "./useSheets";
import { Icon, Picker } from "./Icons";
import {
  lazy,
  Suspense,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { db } from "./api";
import type { Member } from "./Team";
import { Meter, AdrenalineBolt, Counter } from "./Resources";
import { DEFAULT_ENEMY_BREATH, enemyBreathPage, minimumEnemyBreath, normalizeSpecialBreath, toggleSpecialBreath } from "./specialBreath";
import "./scenes.css";
import "./sceneLayout.css";
import { autoSceneLayout } from "./autoSceneLayout";
import { decodeLayout } from "./sceneLayoutStorage";
import { ids, reconcile, type LayoutTree } from "./recursiveSceneLayout";
import { useRecursiveSceneGeometry } from "./useRecursiveSceneGeometry";
import { LayoutGrip, LayoutToolbar } from "./SceneLayoutControls";
import type { SceneDrop } from "./sceneDragTargets";
import { addDivider, beginLayout, collapsedMembers, moveBlock, recordLayout, redoLayout, removeDivider, resolveLayout, sectionMembers, toggleDivider, undoLayout, type LayoutHistory, type SceneLayout } from "./sceneLayout";
import { Accordion } from "./ui/Accordion";
import { Button } from "./ui/Button";
import { Select } from "./ui/Select";
import { UiIcon } from "./ui/UiIcon";
import { ModulePalette, paletteStyle } from "./ui/ModulePalette";

import { cloneGraph, type Graph, point, type WriteNode } from "./networkModel";
const Network = lazy(() => import("./Network"));
function SceneReference({ name, src, compact }: { name: string; src: string; compact: boolean }) {
  const dialog = useRef<HTMLDialogElement>(null);
  return <>
    <button type="button" className={compact ? "scene-reference-preview" : "scene-reference-preview scene-reference-full"} aria-label={"Ampliar " + name} onClick={() => dialog.current?.showModal()}>
      <img className="scene-image" alt={name} src={src} />
      {compact && <span>Ampliar imagem</span>}
    </button>
    <dialog ref={dialog} className="scene-reference-dialog" aria-label={name} onClick={e => { if (e.target === e.currentTarget) dialog.current?.close(); }}>
      <header><strong>{name}</strong><button type="button" aria-label="Fechar imagem" onClick={() => dialog.current?.close()}>×</button></header>
      <img alt={name} src={src} />
    </dialog>
  </>;
}

const titles = {
  counter: "Contador",
  objective: "Objetivo",
  text: "Texto público",
  image: "Imagem",
  npc: "NPC aliado",
  companion: "Companheiro",
  net: "Netrunning",
  chase: "Perseguição",
  hack: "Quickhacking",
  enemy: "Inimigo",
};
const labels = {
  count: "Valor",
  trace: "Rastreio",
  progress: "Progresso",
  speed: "Velocidade",
  breath: "Fôlego perdido",
  status: "Estado",
};
const texts = {
  objective: "Objetivo",
  description: "Descrição",

  defense: "Defesa",
  attack: "Ataque",

  ability: "Habilidade especial",
};
type Kind = keyof typeof titles;
type Key = keyof typeof labels;
type TextKey = keyof typeof texts;
const fields: Record<Kind, Key[]> = {
  counter: ["count"],
  text: [],
  objective: [],
  image: [],
  npc: ["breath"],
  companion: [],
  net: ["trace"],
  chase: ["progress", "speed"],
  hack: ["status"],
  enemy: ["breath"],
};
const info: Record<Kind, TextKey[]> = {
  counter: ["description"],
  objective: ["description"],
  text: ["description"],
  image: ["description"],
  npc: ["ability", "description"],
  companion: [],
  net: ["description"],
  chase: ["objective", "description", "ability"],
  hack: ["defense", "description"],
  enemy: ["defense", "attack", "description", "ability"],
};
type Base = Partial<Graph> & {
  countLabel?: string;
  color?: string;
  down?: boolean;
  image?: string;
  owner?: string;
  ref?: string;
  traits?: RecordData;
  icon?: string;
  specialBreath?: number[];
  abilities?: { name: string; effect: string; color?: string; icon?: string; cost?: number }[];
  control?: boolean;
  runners?: string[];
  id: string;
  name: string;
  kind: Kind;
  hidden?: string[];
  visible?: boolean;
} & Partial<Record<TextKey, string>>;
export type Module = Base & {
  fragment?: "ability" | "ice";
  visible: boolean;
  hidden: string[];
  goal?: number;
  capacity?: number;
  allow: Partial<Record<Key, string[]>>;
  initial: Partial<Record<Key, number | string>>;
};
type Draft = {
  id: string;
  name: string;
  notes: string;
  version: number;
  modules: Module[];
};
type State = {
  version: number;
  edit: boolean;
  value: number | string;
  max: number | null;
};
type Card = Base & { states: Partial<Record<Key, State>> };
type Scene = {
  name?: string;
  revision: number;
  seq: number;
  source?: string;
  sceneKey?: string;
  draftVersion?: number;
  unpublished?: boolean;
  modules?: Card[];
  layout?: { tree: LayoutTree; dividers: Record<string, string>; dividerColors?: Record<string, string> };
  layoutVersion?: number;
};
type Send = (v: number | string, version: number) => Promise<void>;
const uid = () => crypto.randomUUID();
const fresh = (): Draft => ({
  id: uid(),
  name: "",
  notes: "",
  version: 0,
  modules: [],
});
function create(kind: Kind): Module {
  const m: Module = {
    kind,
    id: uid(),
    name: "",
    visible: true,
    hidden: [],
    allow: {},
    initial: {},
  };
  if (kind === "counter") {
    Object.assign(m, {
      color: moduleDefaultColor.counter,
      down: false,
      capacity: 6,
      initial: { count: 0 },
    });
  }
  if (kind === "chase") {
    m.goal = 10;
    m.initial = { progress: 0, speed: 0 };
  }
  if (kind === "npc") {
    m.capacity = 3;
    m.initial = { breath: 0 };
    m.traits = { ...baseTraits };
  }
  if (kind === "enemy") {
    m.capacity = DEFAULT_ENEMY_BREATH;
    m.initial = { breath: 0, status: "" };
  }
  if (kind === "hack") m.initial = { status: "Acessível" };
  if (kind === "net") {
    Object.assign(m, {
      name: "Arquitetura NET",
      nodes: [point("entry", 0, 0)],
      edges: [],
      runners: [],
      initial: { trace: 0 },
    });
  }
  return m;
}
const label = (kind: Kind, k: TextKey) =>
  kind === "npc" && k === "ability"
    ? "Auxílio"
    : kind === "npc" && k === "description"
    ? "Defeito"
    : kind === "net" && k === "description"
    ? "Descrição, regras e programas"
    : k === "ability" && kind === "enemy"
    ? "Vantagens e ações especiais"
    : texts[k];
const names = {
  counter: "Nome do contador",
  text: "Título",
  objective: "Objetivo",
  image: "Legenda",
  npc: "Nome do NPC",
  companion: "Companheiro",
  net: "Nome da rede",
  chase: "Veículo",
  hack: "Alvo",
  enemy: "Nome do inimigo",
};
async function rpc<T>(fn: string, params: Record<string, unknown> = {}) {
  const { data, error } = await db!.rpc(fn, params).abortSignal(
    AbortSignal.timeout(20000),
  );
  if (error) {
    throw Error(
      error.code === "40001" ||
        error.code === "22023" && error.message.startsWith("Valor")
        ? error.message
        : error.code === "21000"
        ? "O servidor impediu a troca de cena. O rascunho continua salvo."
        : error.code === "42501"
        ? "Seu acesso mudou. Confira a mesa."
        : error.code === "22023"
        ? (error.message || "Dados da cena inválidos.")
        : !error.code || error.message.includes("fetch")
        ? "Sem resposta do servidor. Confira a conexão e tente novamente."
        : "O servidor recusou a operação de cena (" + error.code + ").",
    );
  }
  return data as T;
}
function message(e: unknown) {
  return e instanceof Error ? e.message : "Falha na operação.";
}
function Emblem({ kind }: { kind: Kind }) {
  return (
    <svg
      className="emblem"
      viewBox="0 0 32 32"
      width="30"
      height="30"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      {kind === "counter"
        ? <circle cx="16" cy="16" r="11" />
        : ["objective", "image", "text"].includes(kind)
        ? <path d="M6 5H26V27H6ZM11 12H21M11 18H19" />
        : kind === "net"
        ? <path d="M5 6h8v8H5zM19 18h8v8h-8zM13 10h10v8M9 14v8h10" />
        : kind === "chase"
        ? (
          <path d="M4 25a13 13 0 1 1 24 0M4 18h4m16 0h4M16 6v4M8 10l3 3m5 7 7-9M6 25h20M14 20a2 2 0 1 1 4 0 2 2 0 1 1-4 0" />
        )
        : kind === "hack"
        ? (
          <path d="M7 7h18v18H7zM12 3v4m8-4v4m0 18v4m-8-4v4M3 12h4m-4 8h4m18 0h4m-4-8h4M18 10l-6 7h8l-5 6" />
        )
        : kind === "companion"
        ? (
          <>
            <circle cx="7" cy="13" r="2.4" />
            <circle cx="13" cy="7.5" r="2.4" />
            <circle cx="21" cy="8.5" r="2.4" />
            <circle cx="26" cy="15" r="2.4" />
            <path d="M9 22q7-15 14 0c3 7-4 4-7 4s-10 2-7-4Z" />
          </>
        )
        : kind === "npc"
        ? (
          <>
            <circle cx="13" cy="10" r="5" />
            <path d="M4 25c0-11 18-11 18 0M25 10v8m-4-4h8" />
          </>
        )
        : (
          <path d="M4 12V5h7m10 0h7v7M4 20v7h7m10 0h7v-7M9 23c1-7 13-7 14 0m-3-11a4 4 0 1 1-8 0 4 4 0 1 1 8 0" />
        )}
    </svg>
  );
}
function Text(
  {
    title,
    value,
    set,
    long = false,
    rich = false,
    required = false,
    limit = 20000,
    readOnly,
  }: {
    readOnly?: boolean;
    title: string;
    value?: string;
    set: (s: string) => void;
    long?: boolean;
    rich?: boolean;
    required?: boolean;
    limit?: number;
  },
) {
  const props = {
    value: value ?? "",
    required,
    maxLength: limit,
    readOnly,
    "aria-label": title,
  };
  const Wrapper = rich ? "div" : "label";
  return (
    <Wrapper className="ui-field">
      {title}
      {rich ? <RichTextEditor label={title} value={value ?? ""} disabled={readOnly} onChange={set} onBlur={() => {}} /> : long
        ? (
          <textarea
            className="ui-input"
            {...props}
            rows={3}
            onChange={(e) => set(e.target.value)}
          />
        )
        : <input className="ui-input" {...props} onChange={(e) => set(e.target.value)} />}
    </Wrapper>
  );
}
function NumberBox(
  { title, value, min = 0, max, set }: {
    title: string;
    value?: number;
    min?: number;
    max?: number;
    set: (n: number) => void;
  },
) {
  return (
    <label className="ui-field">
      {title}
      <input
        className="ui-input"
        aria-label={title}
        type="number"
        min={min}
        max={max}
        required
        inputMode="numeric"
        value={Number.isFinite(value) ? value : ""}
        onChange={(e) => set(e.target.valueAsNumber)}
        onFocus={(e) => e.target.select()}
      />
    </label>
  );
}
function Visibility(
  { m, k, patch }: {
    m: Module;
    k: string;
    patch: (p: Partial<Module>) => void;
  },
) {
  return (
    <label className="sc-check">
      <input
        type="checkbox"
        checked={!m.hidden.includes(k)}
        onChange={(e) =>
          patch({
            hidden: e.target.checked
              ? m.hidden.filter((x) => x !== k)
              : [...m.hidden, k],
          })}
      />Mostrar {k === "image" ? "Retrato" : k in labels ? labels[k as Key] : label(m.kind, k as TextKey)}
    </label>
  );
}
type Roster = {
  sheets: Store;
  people: Member[];
  own: string | null;
  director: boolean;
};
function Links(
  { m, roster, patch, live = false }: {
    live?: boolean;
    m: Base;
    roster: Roster;
    patch: (p: Partial<Module>) => void;
  },
) {
  const { people, sheets } = roster;
  const car = m.kind === "chase";
  const choices = people.flatMap((person) => {
    const f = sheets.rows(person.id);
    const keys = car
      ? (hasVehicle(f) ? ["vehicle"] : [])
      : Object.keys(f).filter((k) => k.startsWith("companion:"));
    return keys.map((ref) => {
      const name = String(
        car
          ? f.vehicle || "Veículo"
          : (f[ref] as RecordData).name || "Companheiro",
      );
      return {
        key: person.id + "/" + ref,
        owner: person.id,
        ref,
        name,
        person: person.name,
      };
    });
  });
  const key = m.owner ? m.owner + "/" + (car ? "vehicle" : m.ref) : "";
  const selected = choices.find((x) => x.key === key);
  return (
    <div className="scene-link">
      <label>
        {car ? "Veículo da equipe" : "Companheiro da equipe"}
        <Select
          required={!car}
          value={key}
          onChange={(e) => {
            const x = choices.find((v) => v.key === e.target.value);
            if (!x) {
              patch({ owner: undefined });
              return;
            }
            patch({
              owner: x.owner,
              ref: car ? undefined : x.ref,
              name:
                (car && m.name && m.name !== selected?.name ? m.name : x.name)
                  .slice(0, 160),
            });
          }}
        >
          <option value="">
            {car
              ? "Sem vínculo · velocidade manual"
              : "Selecione um companheiro"}
          </option>
          {key && !selected && (
            <option value={key} disabled>Indisponível</option>
          )}
          {choices.map((x) => (
            <option key={x.key} value={x.key}>{x.person} · {x.name}</option>
          ))}
        </Select>
      </label>
      {key && !selected && (
        <small role="alert">Vínculo indisponível. Selecione novamente.</small>
      )}
      {!live && selected && <Linked m={m} roster={roster} />}
      {!car && !choices.length && (
        <small>Adicione um companheiro na aba Aliados da ficha.</small>
      )}
    </div>
  );
}
function Linked(
  { m, roster, live = false, send }: {
    m: Base;
    roster: Roster;
    live?: boolean;
    send?: Send;
  },
) {
  const { sheets, people, own, director } = roster;
  const person = people.find((p) => p.id === m.owner);
  const f = person && sheets.rows(person.id);
  const editable = live && (director || own === m.owner);
  if (!person || !f) return <small>Ficha indisponível</small>;
  if (m.kind === "companion") {
    const ref = m.ref ?? "";
    const card = f[ref] as RecordData;
    if (!card || !ref.startsWith("companion:")) {
      return <small>Companheiro indisponível</small>;
    }
    return (
      <>
        <small>Companheiro de {person.name}</small>
        <Ally
          data={card}
          companion
          change={editable
            ? (v) => sheets.edit(person.id, ref, { ...card, loss: v })
            : undefined}
        />
      </>
    );
  }
  if (!hasVehicle(f)) return <small>Veículo indisponível</small>;
  return (
    <div className="linked-car">
      <div className="linked-car-heading"><strong>
        <VehicleTypeIcon type={String(f.vehicleType ?? "")} /> {String(f.vehicle || "Veículo")} ·{" "}
        {person.name}
      </strong></div>
      <VehicleStatus
        data={f}
        change={editable ? (k, v) => sheets.edit(person.id, k, v) : undefined}
        hideSpeed={!editable && !!send}
      />
      {!editable && send && (
        <LiveState
          field="speed"
          state={{
            version: sheets.saved.get(person.id + "/vehicleSpeed")?.version ??
              0,
            edit: true,
            value: typeof f.vehicleSpeed === "number"
              ? f.vehicleSpeed
              : Number(f.speed ?? 0),
            max: 6,
          }}
          send={send}
        />
      )}
    </div>
  );
}
function ModuleMenu({ name, children }: { name: string; children: React.ReactNode }) {
  const ref = useRef<HTMLDetailsElement>(null);
  const [open, setOpen] = useState(false);
  useEffect(() => {
    if (!open) return;
    const menu = ref.current!;
    function outside(event: PointerEvent) {
      if (event.target instanceof Node && !menu.contains(event.target)) menu.open = false;
    }
    document.addEventListener("pointerdown", outside);
    return () => document.removeEventListener("pointerdown", outside);
  }, [open]);
  return (
    <details
      className="model-menu"
      ref={ref}
      onToggle={(e) => setOpen(e.currentTarget.open)}
      onBlur={(e) => {
        if (!e.currentTarget.contains(e.relatedTarget)) e.currentTarget.open = false;
      }}
      onKeyDown={(e) => {
        if (e.key === "Escape" && e.currentTarget.open) {
          e.stopPropagation();
          e.currentTarget.open = false;
          e.currentTarget.querySelector("summary")?.focus({ preventScroll: true });
        }
      }}
    >
      <summary aria-label={"Opções de " + name} title={"Opções de " + name}><UiIcon name="settings" /></summary>
      <div className="module-actions" onClick={(e) => {
        if (e.target instanceof Element && e.target.closest("button")) {
          ref.current!.open = false;
          ref.current!.querySelector("summary")?.focus({ preventScroll: true });
        }
      }}>
        {children}
      </div>
    </details>
  );
}
function SpecialBreathEditor({ capacity, minimum, positions, change }: {
  capacity: number; minimum: number; positions?: number[];
  change: (config: Pick<Module, "capacity" | "specialBreath">) => void;
}) {
  const [requestedPage, setPage] = useState(1);
  const selected = normalizeSpecialBreath(positions, capacity);
  const { page, pages, start, end } = enemyBreathPage(capacity, requestedPage);
  const resize = (next: number) => {
    change({ capacity: next, specialBreath: normalizeSpecialBreath(selected, next) });
    setPage(enemyBreathPage(next, page).page);
  };
  return (
    <Meter title="Fôlego" tint="red" max={capacity} value={selected.length}
      specialSegments={selected} toggleSpecial={n => change({ capacity, specialBreath: toggleSpecialBreath(selected, capacity, n) })}
      segmentRange={{ start, end }}
      headerEnd={<Counter title="Fôlego total" value={capacity} min={minimum} change={resize} />}
      note="Clique nas caixas para torná-las especiais ou normais.">
      {pages > 1 && <div className="breath-page">
        <small>Caixas {start}–{end} de {capacity}</small>
        <Counter title="Página de caixas" value={page} min={1} max={pages} change={setPage} />
      </div>}
    </Meter>
  );
}
function Configure(
  {
    m,
    people,
    patch,
    remove,
    roster,
    menu,
    liveAdd = false,
    modelEdit = false,
    editing = false,
    liveBreathLoss = 0,
    expanded = true,
    toggle,
  }: {
    expanded?: boolean;
    toggle?: () => void;
    roster: Roster;
    menu?: React.ReactNode;
    liveAdd?: boolean;
    modelEdit?: boolean;
    editing?: boolean;
    liveBreathLoss?: number;
    m: Module;
    people: Member[];
    patch: (p: Partial<Module>) => void;
    remove: () => void;
  },
) {
  const abilities = (m.abilities ?? []).map(a => a.cost === undefined ? a : { ...a, cost: normalizeActionCost(a.cost) });
  const updateAbilities = (next: typeof abilities) => patch({ abilities: next });
  const [activeAbility, setActiveAbility] = useState<number | null>(null);
  const [abilityPicker, setAbilityPicker] = useState<"advantage" | "action">();
  const abilityFragment = modelEdit && m.fragment === "ability";
  const init = (k: Key, v: number | string) =>
    patch({ initial: { ...m.initial, [k]: v } });
  return (
    <section
      id={(modelEdit ? "model-module-" : "module-") + m.id}
      data-module={modelEdit ? undefined : m.id}
      style={moduleColor(m)}
      className={"scene-card setup ui-scene-card " + m.kind + (m.color ? " module-colored" : "") + (expanded ? " editing" : "")}
    >
      <div className="sc-row module-heading">
        <h3>
          <span className="module-symbol">{m.icon ? <Icon value={m.icon} /> : <Emblem kind={m.kind} />}</span>
          <span>{m.name || titles[m.kind]}</span>
        </h3>
        {<div className="module-controls">
          <ModulePalette value={m.color} defaultColor={moduleDefaultColor[m.kind]} onChange={(color) => patch({ color })} onReset={() => patch({ color: m.kind === "counter" ? moduleDefaultColor.counter : undefined })} />
          {menu}
          {toggle && (
            <Button
              variant="ghost"
              className="module-edit-toggle ui-icon-button"
              aria-label={(expanded ? "Recolher " : "Editar ") +
                (m.name || titles[m.kind])}
              aria-expanded={expanded}
              onClick={toggle}
              aria-controls={"edit-" + m.id}
            >
              <UiIcon name={expanded ? "chevron" : "pencil"} className={expanded ? "module-collapse-icon" : undefined} />
            </Button>
          )}
        </div>}
        {!abilityFragment && <label
          className="sc-check audience"
          title="Incluir este módulo na visão dos jogadores"
        >
          <input
            type="checkbox"
            aria-label="Revelar módulo"
            checked={m.visible}
            onChange={(e) => patch({ visible: e.target.checked })}
          />
          {m.visible
            ? (modelEdit ? "Visível por padrão" : liveAdd ? "Visível à mesa" : "Na prévia")
            : "Só Diretor"}
        </label>}
      </div>
      <div
        className="module-edit"
        id={(modelEdit ? "model-edit-" : "edit-") + m.id}
        hidden={!expanded}
      >
        {!abilityFragment && <>
        {!modelEdit && (m.kind === "companion" || m.kind === "chase") && (editing ? (
          <small>{m.kind === "chase" ? "Para alterar o vínculo do veículo, use o seletor de veículo no cartão da perseguição ativa." : "O vínculo do companheiro não pode ser alterado neste editor."}</small>
        ) : <Links m={m} roster={roster} patch={patch} />)}
        <div className="module-identity">
          {m.kind !== "companion" && (
            <Text
              title={names[m.kind]}
              value={m.name}
              set={(name) => patch({ name })}
              required
              limit={160}
            />
          )}
          <Picker value={m.icon} set={(icon) => patch({ icon })} />
        </div>
        {(["image", "npc", "enemy"].includes(m.kind)) && (
          <Upload
            caption={m.kind === "image" ? "Imagem de referência" : "Retrato"}
            mode={m.kind === "image" ? "free" : "portrait"}
            value={m.image ?? ""}
            set={(image) => patch({ image })}
          />
        )}
        {m.kind === "counter" && (
          <div className="sc-row">
            <Text title="Rótulo do contador" value={m.countLabel ?? ""} set={(countLabel) => patch({ countLabel })} limit={160} />
            <NumberBox
              title="Segmentos"
              min={1}
              max={99}
              value={m.capacity}
              set={(capacity) => patch({ capacity })}
            />
            <label>
              <input
                type="checkbox"
                checked={m.down}
                onChange={(e) => patch({ down: e.target.checked })}
              />Decrescente
            </label>
          </div>
        )}
        
        {m.kind === "npc" && (
          <Traits
            data={m.traits ?? baseTraits}
            set={(v) => patch({ traits: { ...m.traits, ...v } })}
          />
        )}
        {m.kind === "net" && expanded && (
          <>
            <Suspense fallback={<p>Abrindo mapa…</p>}>
              <Network
                memory={roster.sheets.scope}
                moduleId={modelEdit ? "model-" + m.id : m.id}
                graph={m as Graph}
                update={patch}
              />
            </Suspense>
            {!modelEdit && m.visible && (
              <Accordion icon="shield" className="grant" label={"Quem pode marcar nós? · " + (m.runners?.length
                    ? "Diretor + " + m.runners.length
                    : "Diretor")}>
                {people.length
                  ? people.map((p) => (
                    <label className="sc-check" key={p.id}>
                      <input
                        type="checkbox"
                        checked={m.runners?.includes(p.id) ?? false}
                        onChange={(e) =>
                          patch({
                            runners: e.target.checked
                              ? [...m.runners ?? [], p.id]
                              : m.runners?.filter((id) => id !== p.id),
                          })}
                      />
                      {p.name}
                    </label>
                  ))
                  : <p>Não há personagens ativos.</p>}
              </Accordion>
            )}
          </>
        )}
        {!!info[m.kind].length && (
          <div className="config-grid">
            {info[m.kind].filter(k => m.kind !== "enemy" || k !== "ability").map((k) => (
              <div key={k} className={"config-" + k}>
                <Text
                  title={label(m.kind, k)}
                  rich={["description", "ability", "objective"].includes(k)}
                  value={m[k]}
                  set={(v) => patch({ [k]: v })}
                />
              </div>
            ))}
          </div>
        )}
        {!!fields[m.kind].length && (
          <div className="sc-states">
            {fields[m.kind].map((k) => {
              if (k === "speed" && m.owner) return null;
              if (k === "breath" && m.kind === "enemy") return (
                <SpecialBreathEditor key={k} capacity={m.capacity ?? DEFAULT_ENEMY_BREATH}
                  minimum={minimumEnemyBreath(Number(m.initial.breath), liveBreathLoss)}
                  positions={m.specialBreath} change={patch} />
              );
              const max = k === "progress"
                ? m.goal
                : k === "speed" || k === "trace"
                ? 6
                : m.capacity;
              return (
                <div key={k} className="config-state">
                  <div className="sc-row">
                    {k === "progress" && (
                      <NumberBox
                        title="Meta · 6 a 18"
                        min={6}
                        max={18}
                        value={m.goal}
                        set={(goal) => patch({ goal })}
                      />
                    )}
                    {k === "status"
                      ? (
                        <HackStatus value={String(m.initial[k] ?? "")} change={v => init(k, v)} />
                      )
                      : (
                        <NumberBox
                          title={labels[k] + " inicial"}
                          max={max}
                          value={Number(m.initial[k])}
                          set={(v) => init(k, v)}
                        />
                      )}
                  </div>
                  {k === "speed" && (
                    <small>
                      Veículo de partida · 1 a 3. Velocidade atual · 0 a 6.
                    </small>
                  )}
                </div>
              );
            })}
          </div>
        )}
        </>}
        {m.kind === "enemy" && (
          <div className="enemy-editor-abilities">
            {[false, true].map(special => <div key={String(special)} className="enemy-editor-abilities">
            <div className="enemy-section-heading">
              <strong>{special ? "Ações especiais" : "Vantagens"}</strong>
              <div className="enemy-section-actions">
                <Button variant="ghost" onClick={() => {
                  setActiveAbility(abilities.length);
                  updateAbilities([...abilities, { name: "", effect: "", ...(special ? { cost: 1 } : {}) }]);
                }}><UiIcon name="plus" /> {special ? "Ação" : "Vantagem"}</Button>
                {!abilityFragment && <Button variant="ghost" aria-label={special ? "Adicionar ação especial do modelo" : "Adicionar vantagem do modelo"} onClick={() => setAbilityPicker(special ? "action" : "advantage")}>
                  Do modelo
                </Button>}
              </div>
            </div>
            {abilities.map((a, i) => (a.cost !== undefined) === special && (
              <div key={i} className="ability ability-compact ability-accent" style={abilityColor(a.color, special ? "#ffc247" : m.color)}>
                <div className="ability-heading">
                  <Picker value={a.icon} set={(icon) => updateAbilities(abilities.map((v, j) => i === j ? { ...v, icon: icon || undefined } : v))} />
                  <Button variant="ghost" className="ability-toggle" aria-expanded={activeAbility === i}
                    onClick={() => setActiveAbility(activeAbility === i ? null : i)}>
                    <span>{a.name || (special ? "Nova ação" : "Nova vantagem")}</span>{special && <ActionCost cost={a.cost ?? 0} />}<UiIcon name="chevron" />
                  </Button>
                  <ModulePalette value={a.color ?? (special ? "#ffc247" : m.color)} defaultColor={special ? "#ffc247" : m.color ?? "#ff8198"} onChange={(color) => updateAbilities(abilities.map((v, j) => i === j ? { ...v, color } : v))} onReset={() => updateAbilities(abilities.map((v, j) => i === j ? { ...v, color: undefined } : v))} />
                  <Button variant="ghost" className="ui-icon-button" aria-label="Duplicar capacidade" title="Duplicar capacidade"
                    onClick={() => {
                      setActiveAbility(abilities.length);
                      updateAbilities([...abilities, { ...a }]);
                    }}><UiIcon name="copy" /></Button>
                  <Button variant="danger" className="ui-icon-button" aria-label="Remover capacidade" title="Remover capacidade"
                    onClick={async () => {
                      if (await confirmAction("Remover capacidade?")) {
                        setActiveAbility(null);
                        updateAbilities(abilities.filter((_, j) => i !== j));
                      }
                    }}><UiIcon name="trash" /></Button>
                </div>
                {activeAbility === i && <div className="ability-fields">
                  <Text title="Nome da capacidade" limit={160} value={a.name}
                    set={(name) => updateAbilities(abilities.map((v, j) => i === j ? { ...v, name } : v))} />
                  {special && <NumberBox title="Custo de ativação · Adrenalina" min={0} max={ACTION_COST_MAX} value={a.cost} set={(cost) => updateAbilities(abilities.map((v, j) => i === j ? { ...v, cost: normalizeActionCost(cost) } : v))} />}
                  <Text title="Efeito da capacidade" rich value={a.effect}
                    set={(effect) => updateAbilities(abilities.map((v, j) => i === j ? { ...v, effect } : v))} />
                </div>}
              </div>
            ))}

            </div>)}
            {m.ability && <div className="enemy-special-editor">
              <Button variant="ghost" onClick={() => {
                setActiveAbility(abilities.length);
                patch({ abilities: [...abilities, { name: "Ação especial", effect: m.ability ?? "", cost: 1 }], ability: "" });
              }}>Converter ação especial antiga</Button>
              <Text title="Ações especiais antigas" rich value={m.ability} set={(ability) => patch({ ability })} />
            </div>}
          </div>
        )}
        {abilityPicker && expanded && createPortal(
          <Models titles={titles} close={() => setAbilityPicker(undefined)} pickAbility={{
            special: abilityPicker === "action",
            insert: ability => {
              setActiveAbility(abilities.length);
              updateAbilities([...abilities, ability]);
            },
          }} />, document.body)}
        {!abilityFragment && !!fields[m.kind].length && (
          <Accordion className="advanced" icon="shield" label={(modelEdit ? "Visibilidade padrão" : "Visibilidade e permissões") + (m.hidden.length
                ? " · " + m.hidden.length + " oculto(s)"
                : "")}>
            <div className="visibility-grid">
              {[...info[m.kind], ...fields[m.kind], ...(["npc", "enemy"].includes(m.kind) ? ["image"] : [])].map((k) => (
                <Visibility key={k} m={m} k={k} patch={patch} />
              ))}
            </div>
            {!modelEdit && fields[m.kind].map((k) => {
              const allowed = m.allow[k] ?? [];
              return (
                <div key={k}>
                  {m.visible && !m.hidden.includes(k) && (
                    <Accordion className="grant" icon="shield" label={"Quem pode alterar " + labels[k].toLowerCase() + "? · " + (allowed.length
                          ? "Diretor + " + allowed.length
                          : "Diretor")}>
                      {people.length
                        ? people.map((p) => (
                          <label key={p.id} className="sc-check">
                            <input
                              type="checkbox"
                              checked={allowed.includes(p.id)}
                              onChange={(e) =>
                                patch({
                                  allow: {
                                    ...m.allow,
                                    [k]: e.target.checked
                                      ? [...allowed, p.id]
                                      : allowed.filter((id) =>
                                        id !== p.id
                                      ),
                                  },
                                })}
                            />
                            {p.name}
                          </label>
                        ))
                        : <p>Não há personagens ativos.</p>}
                    </Accordion>
                  )}
                </div>
              );
            })}
          </Accordion>
        )}
        <Button variant={liveAdd ? "ghost" : "danger"} className="sc-remove" onClick={remove}>
          {!liveAdd && <UiIcon name="trash" />}
          {liveAdd ? "Cancelar" : "Remover módulo"}
        </Button>
      </div>
    </section>
  );
}
const hackStatuses = ["Hackeado", "Interferido", "Sabotado", "Bloqueado", "Protegido", "Acessível"] as const;
const hackIcons = ["check", "activity", "zap", "lock", "shield", "unlock"] as const;
function HackStatus({ value, change, disabled = false }: { value: string; change?: (value: string) => void; disabled?: boolean }) {
  const [open, setOpen] = useState(false);
  const trigger = useRef<HTMLButtonElement>(null);
  const panel = useRef<HTMLDivElement>(null);
  const index = hackStatuses.findIndex(status => status === value);
  const content = <>{index >= 0 && <UiIcon name={hackIcons[index]!} />}{value || "—"}</>;
  useEffect(() => {
    if (!open) return;
    const close = () => setOpen(false);
    const outside = (e: PointerEvent) => {
      if (e.target instanceof Node && !panel.current?.contains(e.target) && !trigger.current?.contains(e.target)) close();
    };
    const key = (e: KeyboardEvent) => {
      if (e.key === "Escape") { e.preventDefault(); e.stopPropagation(); close(); trigger.current?.focus({preventScroll:true}); }
    };
    document.addEventListener("pointerdown", outside);
    document.addEventListener("keydown", key, true);
    window.addEventListener("resize", close);
    window.addEventListener("scroll", close, true);
    panel.current?.querySelector<HTMLButtonElement>('[aria-pressed="true"], button')?.focus({preventScroll:true});
    return () => {
      document.removeEventListener("pointerdown", outside);
      document.removeEventListener("keydown", key, true);
      window.removeEventListener("resize", close);
      window.removeEventListener("scroll", close, true);
    };
  }, [open]);
  const anchor = open ? trigger.current?.getBoundingClientRect() : undefined;
  return <div className="hack-status-panel"><div className="hack-status-current" data-tone={index}><small>ESTADO</small>
    {change ? <button ref={trigger} type="button" className="hack-status-trigger" disabled={disabled} aria-label={"Alterar estado: " + value} aria-expanded={open} aria-haspopup="dialog" onClick={() => setOpen(v => !v)}>{content}<UiIcon name="chevron" /></button> : <strong>{content}</strong>}
    </div>{open && change && !disabled && anchor && createPortal(<div ref={panel} className="hack-status-panel hack-status-popover mn-palette-popover" role="dialog" aria-label="Alterar estado do alvo" style={{left: Math.max(8, Math.min(anchor.left, window.innerWidth - 248)), top: anchor.bottom + 156 < window.innerHeight ? anchor.bottom + 5 : Math.max(8, anchor.top - 150)}}>
      <div className="hack-status" role="group" aria-label="Estados disponíveis">{hackStatuses.map((status, i) => <button key={status} type="button" data-tone={i} aria-pressed={value === status} onClick={() => { setOpen(false); trigger.current?.focus({preventScroll:true}); change(status); }}><UiIcon name={hackIcons[i]!} />{status}</button>)}</div>
    </div>, trigger.current?.closest("dialog") ?? document.body)}</div>;
}
function LiveState(
  { field, state, send, customLabel, specialBreath }: { field: Key; state: State; send?: Send; customLabel?: string; specialBreath?: number[] },
) {
  const [edit, set] = useState<
    { value: number | string; version: number } | null
  >(null);
  const [busy, lock] = useState(false), [error, fail] = useState("");
  const write = !!send && state.edit;
  async function save(v: number | string, version: number) {
    if (!send || busy) return;
    lock(true);
    fail("");
    set({ value: v, version });
    try {
      await send(v, version);
      set(null);
    } catch (e) {
      fail(message(e));
    } finally {
      lock(false);
    }
  }
  const displayLabel = customLabel?.trim() || labels[field];
  const value = edit?.value ?? state.value;
  const max = state.max ?? 0;
  const specials = field === "breath" ? normalizeSpecialBreath(specialBreath, max) : [];
  const changed = edit && edit.version !== state.version && !busy;
  return (
    <div className="live-control">
      {field === "count" && write && (
        <span className="stepper">
          {[-1, 1].map((step) => (
            <button
              key={step}
              disabled={busy || !!error || +value + step < 0 ||
                +value + step > max}
              type="button"
              onClick={() => save(+value + step, state.version)}
            >
              {step === 1 ? "+" : "−"}
            </button>
          ))}
        </span>
      )}
      {field === "status"
        ? <HackStatus value={String(value)} change={write ? v => void save(v, state.version) : undefined} disabled={busy || !!error || !!changed} />
        : max <= 36
        ? (
          <Meter
            title={displayLabel}
            variant={field === "speed" ? "speed" : "default"}
            value={Number(value)}
            max={max}
            specialSegments={specials}
            note={field === "trace"
              ? (Number(value) < 3
                ? "Oculto"
                : Number(value) < 6
                ? "Detectado"
                : "Rastreado")
              : undefined}
            tint={field === "trace"
              ? "trace"
              : field === "breath"
              ? "red"
              : field === "speed"
              ? "mint"
              : ""}
            change={write && !busy && !error
              ? (v) => void save(v, state.version)
              : undefined}
          />
        )
        : (
          <>
            <b>{displayLabel} · {value} / {max}</b>
            <progress value={Number(value)} max={max} />
            {!!specials.length && <small className="special-breath-summary"><AdrenalineBolt /> Caixas especiais: {specials.join(", ")}</small>}
            {write && (
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  void save(value, edit?.version ?? state.version);
                }}
              >
                <fieldset disabled={busy}>
                  <NumberBox
                    title={displayLabel}
                    value={Number(value)}
                    max={max}
                    set={(v) =>
                      set({
                        value: v,
                        version: edit?.version ?? state.version,
                      })}
                  />
                  <button type="submit" disabled={busy || !!changed}>
                    Salvar
                  </button>
                </fieldset>
              </form>
            )}
          </>
        )}
      {(error || changed) && (
        <div role="alert">
          <p>
            {error || "Estado alterado em outra janela."} Valor da mesa ·{" "}
            {state.value || "0"}
          </p>
          <button
            type="button"
            onClick={() => {
              set(null);
              fail("");
            }}
          >
            Usar valor da mesa
          </button>
          <button
            type="button"
            disabled={busy}
            onClick={() => save(value, state.version)}
          >
            Confirmar minha edição
          </button>
        </div>
      )}
    </div>
  );
}
const sections: Kind[] = [
  "hack",
  "enemy",
  "npc",
  "companion",
  "chase",
  "net",
  "counter",
  "objective",
  "text",
  "image",
];
const headings = {
  counter: "Contadores",
  text: "Informações",
  objective: "Objetivos",
  image: "Referências",
  npc: "NPCs aliados",
  companion: "Companheiros",
  hack: "Quickhacking",
  enemy: "Inimigos",
  chase: "Perseguições",
  net: "Netrunning",
};
function abilityColor(color?: string, parent?: string): React.CSSProperties {
  const accent = [color, parent].find((value) => value && /^#[0-9a-f]{6}$/i.test(value));
  return { "--ability-accent": accent ?? "#ff8198" } as React.CSSProperties;
}
function moduleColor(m: Base): React.CSSProperties {
  if (!m.color || !/^#[0-9a-f]{6}$/i.test(m.color)) return {};
  return { ...paletteStyle(m.color), ...(m.kind === "counter" ? { "--counter": m.color } : {}) } as React.CSSProperties;
}
function CharacterProfile({ m, children }: { m: Card; children: React.ReactNode }) {
  const portrait = m.image?.startsWith("data:image/jpeg;base64,") ? m.image : undefined;
  const profile = usePortraitFlow(m.kind === "npc" && !!portrait);
  if (!portrait && !m.description && !(m.kind === "npc" && m.ability) && !(m.kind === "enemy" && (m.attack || m.defense || m.states.breath))) return null;
  return <div ref={profile} className={"ally-profile scene-character-profile" + (portrait ? " has-portrait" : "")}>
    {portrait && <div className="seal"><img src={portrait} alt={m.name} /></div>}
    <div className="scene-character-details">{children}</div>
  </div>;
}

function SceneFact({ m, field }: { m: Card; field: TextKey }) {
  if (!m[field]) return null;
  return <div className={"sc-fact fact-" + field}>
    <small>{label(m.kind, field)}{m.hidden?.includes(field) ? " · Privado" : ""}</small>
    <RichTextView value={String(m[field])} />
  </div>;
}

function Projection(
  { scene, change, write, openNet, director, roster, link, reveal, duplicate, editLive, appliedLayout, onLayoutChange, onCollapse }:
    {
      appliedLayout?: SceneLayout;
      onLayoutChange?: (layout?: SceneLayout) => Promise<boolean>;
      onCollapse?: (id: string) => void;
      editLive?: (m: Card) => void;
      duplicate?: (m: Card, mode: "initial" | "current" | "model") => void;
      reveal?: (m: Card) => void;
      link?: (id: string, owner?: string) => void;
      roster: Roster;
      openNet?: () => void;
      director?: boolean;
      write?: (m: Card) => WriteNode;
      scene: Scene;
      change?: (m: Card, k: Key) => Send;
    },
) {
  const [stowed, stow] = useState<string[]>([]);
  const [history, editLayout] = useState<LayoutHistory>();
  const [savingLayout, setSavingLayout] = useState(false);
  const layoutSavingRef = useRef(false);
  const draftLayout = history?.present;
  const allGroups = sections.map(kind => ({
    kind,
    items: (scene.modules ?? []).filter(m => m.kind === kind),
  })).filter(group => group.items.length);
  const layoutGroups = [{ ids: (scene.modules ?? []).map(m => m.id) }];
  const canOrganize = !!director && !!onLayoutChange;
  const organizing = canOrganize && !!draftLayout;
  const layout = resolveLayout(layoutGroups, draftLayout || appliedLayout);
  // Editing always exposes the entire tree, including collapsed sections.
  const hidden = layout && !organizing ? collapsedMembers(layout) : new Set<string>();
  const visibleBlockIds = layoutGroups.flatMap(g => g.ids).filter(id => !stowed.includes(id) && !hidden.has(id));
  const treeSignature = JSON.stringify(layout ? reconcile(layout.tree, [...visibleBlockIds, ...Object.keys(layout.dividers).filter(id => !hidden.has(id))]) : null);
  const geometryTree = useMemo(() => JSON.parse(treeSignature) as LayoutTree, [treeSignature]);
  const geometryRef = useRecursiveSceneGeometry(geometryTree, !!layout);
  const blockOrder = ids(geometryTree);
  const rootRows = geometryTree?.kind === "vertical" ? geometryTree.children : geometryTree ? [geometryTree] : [];
  const rowOf = new Map(rootRows.flatMap((row, index) => ids(row).map(id => [id, String(index)] as const)));
  function adjust(transform: (current: SceneLayout) => SceneLayout) {
    if (layoutSavingRef.current) return;
    editLayout(current => current ? recordLayout(current, transform(resolveLayout(layoutGroups, current.present))) : current);
  }
  function undo() { if (!layoutSavingRef.current) editLayout(current => current && undoLayout(current)); }
  function redo() { if (!layoutSavingRef.current) editLayout(current => current && redoLayout(current)); }
  async function commitLayout(value?: SceneLayout) {
    // A synchronous guard covers double clicks before React disables the toolbar.
    if (layoutSavingRef.current || !onLayoutChange) return false;
    layoutSavingRef.current = true;
    setSavingLayout(true);
    try {
      const ok = await onLayoutChange(value);
      if (ok) editLayout(undefined);
      return ok;
    } finally {
      layoutSavingRef.current = false;
      setSavingLayout(false);
    }
  }
  useEffect(() => {
    if (!organizing || savingLayout) return;
    function onKeyDown(event: KeyboardEvent) {
      if (!(event.ctrlKey || event.metaKey) || event.altKey) return;
      if (event.target instanceof Element && event.target.closest("input,textarea,select,[contenteditable=true]")) return;
      const key = event.key.toLowerCase();
      if (key === "z" || key === "y") {
        event.preventDefault();
        editLayout(current => current && (key === "y" || event.shiftKey ? redoLayout(current) : undoLayout(current)));
      }
    }
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [organizing, savingLayout]);
  const saved = director
    ? scene.modules?.filter((m) => stowed.includes(m.id)) ?? []
    : [];
  function archive(id: string) {
    if (!director || layoutSavingRef.current || !scene.modules?.some(m => m.id === id)) return;
    stow(list => list.includes(id) ? list : [...list, id]);
  }
  function restore(id: string) {
    if (!director || layoutSavingRef.current || !saved.some(m => m.id === id)) return;
    stow(list => list.filter(v => v !== id));
  }
  async function dropModule(id: string, target: SceneDrop) {
    if (!canOrganize || layoutSavingRef.current) return;
    if (target.kind === "dock") { archive(id); return; }
    if (target.kind === "restore") { restore(id); return; }
    if (!blockOrder.includes(target.key) || !ids(layout.tree).includes(id)) return;
    const transform = (current: SceneLayout) => moveBlock(current, id, target.key, target.side, target.scope);
    if (organizing) {
      adjust(transform);
      restore(id);
    } else {
      // Outside arrangement mode, commit the exact same move through the shared layout RPC.
      // Keep the dock entry until the database acknowledges the new position.
      const next = transform(layout);
      if (next === layout || JSON.stringify(next.tree) === JSON.stringify(layout.tree) || await commitLayout(next)) {
        stow(list => list.filter(v => v !== id));
      }
    }
  }
  return (
    <div
      className={"projection" + (layout ? " has-scene-layout" : "") + (savingLayout ? " scene-layout-saving" : "")}
      aria-busy={savingLayout}
    >
      {canOrganize && (allGroups.length > 0 || !!layout && Object.keys(layout.dividers).length > 0) ? <>
        <div className="scene-projection-heading">
          <h2>{scene.name}</h2>
          {!organizing && <Button variant="ghost" className="scene-organize-button"
            onClick={() => editLayout(beginLayout(resolveLayout(layoutGroups, appliedLayout)))}>
            <UiIcon name="settings" /> Organizar cena
          </Button>}
        </div>
        {organizing && layout && <LayoutToolbar
          add={() => { const id = "divider:" + crypto.randomUUID(); adjust(current => addDivider(current, id)); }}
          undo={undo} redo={redo} canUndo={!!history?.past.length} canRedo={!!history?.future.length}
          busy={savingLayout}
          apply={() => { if (draftLayout) void commitLayout(resolveLayout(layoutGroups, draftLayout)); }}
          cancel={() => { if (!layoutSavingRef.current) editLayout(undefined); }}
          reset={() => {
            const root = geometryRef.current;
            if (!root || !root.clientWidth) return;
            const measured = new Map(Array.from(root.querySelectorAll<HTMLElement>("[data-recursive-block]")).map(el => [el.dataset.recursiveBlock, el.getBoundingClientRect()]));
            adjust(current => autoSceneLayout((scene.modules ?? []).map(m => {
              const rect = measured.get(m.id);
              return { id: m.id, kind: m.kind, label: headings[m.kind], height: rect?.height || 180, width: rect?.width || root.clientWidth, minWidth: m.kind === "net" ? root.clientWidth : m.kind === "hack" || m.kind === "enemy" || m.kind === "chase" ? 320 : 240 };
            }), root.clientWidth, label => Object.keys(current.dividers).find(id => current.dividers[id] === label) ?? "divider:" + crypto.randomUUID()));
          }} />}
      </> : <h2>{scene.name}</h2>}
      {canOrganize && !!scene.modules?.length && (
        <div className="module-dock" data-layout-dock role="group" aria-label="Módulos guardados">
          {saved.length === 0 && <span className="module-dock-empty">Arraste módulos para guardar</span>}
          {saved.map(m => (
            <LayoutGrip key={m.id} id={m.id} label={m.name || titles[m.kind]} order={blockOrder}
              fromDock disabled={savingLayout} className="module-dock-entry" click={() => restore(m.id)}
              drop={target => void dropModule(m.id, target)}>
              <span data-drag-icon>{m.icon ? <Icon value={m.icon} /> : <Emblem kind={m.kind} />}</span>
            </LayoutGrip>
          ))}
        </div>
      )}
      <div ref={geometryRef} className={"scene-grid" + (director ? " scene-grid-compact" : "") + (layout ? " scene-grid-custom scene-grid-recursive" : "")}>
        {(() => {
          const groups = allGroups.map(g => ({
            kind: g.kind,
            items: g.items.filter(m => !(director && stowed.includes(m.id))),
          })).filter(group => group.items.length);
          const renderModule = (m: (typeof groups)[number]["items"][number]) => {
          const kind = m.kind;
          return (
            <section key={m.id} className={"scene-flat-block module-section " + kind + "-section"}
              hidden={hidden.has(m.id)} data-recursive-block={m.id} data-layout-row={rowOf.get(m.id)}>
                <div className={kind === "hack" ? "quickhack-targets" : "scene-section-items"}>
                                  <section
                    style={moduleColor(m)}
                    data-hack-status={m.kind === "hack" ? m.states.status?.value : undefined}
                    data-layout-card={m.id}
                    className={"scene-card ui-scene-card " + m.kind + (m.color ? " module-colored" : "") +
                      (m.visible === false ? " secret" : "")}
                    key={m.id}
                  >
                    <div className="module-name">
                      {m.icon
                        ? (
                          <span className="hack-icon" data-drag-icon>
                            <Icon value={m.icon} />
                          </span>
                        )
                        : <Emblem kind={m.kind} />}
                      <div>
                        {(m.kind !== "enemy" && m.kind !== "hack" || m.visible === false) && <small>
                          {m.kind !== "enemy" && m.kind !== "hack" && titles[m.kind]}
                          {m.visible === false ? (m.kind === "hack" || m.kind === "enemy" ? "Só Diretor" : " · Só Diretor") : ""}
                        </small>}
                        <h3>
                          {m.kind === "companion" && m.owner &&
                              m.ref?.startsWith("companion:")
                            ? String(
                              (roster.sheets.rows(m.owner)[m.ref] as RecordData)
                                ?.name || m.name,
                            )
                            : m.name}
                        </h3>
                        {m.kind === "hack" && m.description && <div className="hack-description"><RichTextView value={m.description} />{m.hidden?.includes("description") && <small> · Privado</small>}</div>}
                      </div>
                      {link && m.kind === "chase" && <details className={"chase-link-menu" + (m.owner ? " is-linked" : "")}><summary title="Escolher veículo da equipe" aria-label="Escolher veículo da equipe"><UiIcon name="car-front"/></summary><div className="chase-link-panel"><Links m={m} roster={roster} live patch={(v) => link(m.id, v.owner)} /></div></details>}
                      {editLive && <Button variant="ghost" className="ui-icon-button" title="Editar módulo" aria-label={"Editar " + m.name} onClick={() => editLive(m)}><UiIcon name="pencil" /></Button>}
                      {reveal && (
                        <Button variant="ghost" className={"ui-icon-button module-visibility" + (m.visible ? " is-visible" : "")}
                          aria-label={(m.visible ? "Ocultar " : "Revelar ") + m.name}
                          title={m.visible ? "Visível à mesa · Ocultar" : "Só Diretor · Revelar"}
                          onClick={() => reveal(m)}>
                          <UiIcon name={m.visible ? "eye" : "eye-off"} />
                        </Button>
                      )}
                      {duplicate && m.kind !== "companion" && (
                        <ModuleMenu name={m.name}>
                          <button
                            type="button"
                            onClick={() => duplicate(m, "initial")}
                          >
                            Duplicar configuração
                          </button>
                          {Object.keys(m.states).length > 0 &&
                            (
                              <button
                                type="button"
                                onClick={() => duplicate(m, "current")}
                              >
                                {m.kind === "net"
                                  ? "Duplicar com progresso atual"
                                  : "Duplicar com valores atuais"}
                              </button>
                            )}
                          <button
                            type="button"
                            onClick={() => duplicate(m, "model")}
                          >
                            Salvar modelo
                          </button>
                        </ModuleMenu>
                      )}
                      {director && (
                        <LayoutGrip id={m.id} label={m.name || titles[kind]} order={blockOrder}
                          className="store-module" disabled={savingLayout} click={() => archive(m.id)}
                          drop={target => void dropModule(m.id, target)}>
                          <svg width="16" height="16" viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.6" aria-hidden="true">
                            <path d="M2 3h16v4H2zM4 7v10h12V7M8 10h4" />
                          </svg>
                        </LayoutGrip>
                      )}
                    </div>
                    {m.kind === "counter" && (
                      <strong>
                        {m.down ? "↓ Contagem regressiva" : "↑ Progresso"}
                      </strong>
                    )}
                    {m.kind === "image" &&
                      m.image?.startsWith("data:image/jpeg;base64,") && (
                      <SceneReference name={m.name} src={m.image} compact={!!director} />
                    )}

                    {m.kind === "npc" && (
                      <><CharacterProfile m={m}>{info.npc.map(k => <SceneFact key={k} m={m} field={k} />)}</CharacterProfile><Traits data={m.traits ?? baseTraits} /><NPCAnatomy /></>
                    )}
                    {m.kind === "companion" && (
                      <Linked roster={roster} m={m} live={!!change} />
                    )}
                    {m.kind === "net" && openNet
                      ? (
                        <div className="net-launch">
                          <span>
                            {m.nodes?.length ?? 0} nós ·{" "}
                            {m.nodes?.filter((n) => n.type === "ice").length ??
                              0} Black ICE
                          </span>
                          <button
                            className="accent"
                            type="button"
                            onClick={openNet}
                          >
                            Abrir Netrunning
                          </button>
                        </div>
                      )
                      : m.kind === "net" && (
                        <Suspense fallback={<p>Abrindo mapa…</p>}>
                          <Network
                            memory={roster.sheets.scope}
                            moduleId={m.id}
                            seq={change ? scene.seq : undefined}
                            graph={m as Graph}
                            director={director}
                            write={m.control ? write?.(m) : undefined}
                          />
                        </Suspense>
                      )}
                    {m.kind === "enemy" ? (
                      <CharacterProfile m={m}>
                        {(m.defense || m.attack) && <div className="enemy-combat">
                          <SceneFact m={m} field="defense" />
                          <SceneFact m={m} field="attack" />
                        </div>}
                        {m.states.breath && <div data-state-field="breath">
                          {m.hidden?.includes("breath") && <small>Privado</small>}
                          <LiveState field="breath" state={m.states.breath} send={change?.(m, "breath")} specialBreath={m.specialBreath} />
                        </div>}
                        <SceneFact m={m} field="description" />
                      </CharacterProfile>
                    ) : m.kind === "hack" ? (
                      m.defense ? <div className="hack-defense"><SceneFact m={m} field="defense" /></div> : null
                    ) : m.kind === "chase" ? (
                      info.chase.some(k => m[k]) && <div className="chase-facts">{info.chase.map(k => <SceneFact key={k} m={m} field={k} />)}</div>
                    ) : m.kind === "npc" ? null : info[m.kind].map(k => <SceneFact key={k} m={m} field={k} />)}
                    {m.kind !== "enemy" && !(m.kind === "net" && openNet) && fields[m.kind].map((k) =>
                      m.states[k] && (
                        <div key={k} data-state-field={k}>
                          {m.hidden?.includes(k) && <small>Privado</small>}
                          {k === "speed" && m.owner
                            ? (
                              <Linked
                                m={m}
                                roster={roster}
                                live={!!change}
                                send={m.states.speed?.edit
                                  ? change?.(m, k)
                                  : undefined}
                              />
                            )
                            : (
                              <LiveState
                                field={k}
                                customLabel={k === "count" ? m.countLabel : undefined}
                                state={m.states[k]!}
                                send={change?.(m, k)}
                              />
                            )}
                        </div>
                      )
                    )}
                    {m.kind === "enemy" && [false, true].map(special => m.abilities?.some(a => (a.cost !== undefined) === special) && (
                      <div key={String(special)} className={"enemy-advantages" + (special ? " enemy-actions" : "")}>
                        <h4>{special ? "Ações especiais" : "Vantagens"} {m.hidden?.includes("ability") && <small>· Privado</small>}</h4>
                        {m.abilities?.map((a, i) => (a.cost !== undefined) === special && <div key={i} className="enemy-advantage ability-accent" style={abilityColor(a.color, special ? "#ffc247" : m.color)}>
                          <span className="advantage-icon">{a.icon ? <Icon value={a.icon} /> : <UiIcon name="shield" />}</span>
                          <div><strong>{a.name || (special ? "Ação especial" : "Vantagem")}</strong>{special && <ActionCost cost={a.cost ?? 0} />}<RichTextView value={a.effect ?? ""} /></div>
                        </div>)}
                      </div>
                    ))}
                    {m.kind === "enemy" && m.ability && (
                      <div className="enemy-special">
                        <h4><UiIcon name="activity" /> Ações especiais {m.hidden?.includes("ability") && <small>· Privado</small>}</h4>
                        <RichTextView value={m.ability} />
                      </div>
                    )}
                    {organizing && <div className="scene-layout-card-controls">
                      <LayoutGrip id={m.id} label={m.name || titles[kind]} order={blockOrder}
                        disabled={savingLayout} drop={target => void dropModule(m.id, target)} />
                    </div>}
                  </section>
                </div>
            </section>
          );
          };
          {
            const modules = new Map(groups.flatMap(g => g.items.map(item => [item.id, item] as const)));
            const members = sectionMembers(layout);
            return ids(layout.tree).map(id => {
              const item = modules.get(id);
              if (item) return renderModule(item);
              if (!Object.hasOwn(layout.dividers, id) || hidden.has(id)) return null;
              const label = layout.dividers[id];
              const collapsed = layout.collapsed.includes(id);
              const count = members.get(id)?.filter(key => modules.has(key)).length ?? 0;
              return <section key={id} data-layout-card={id} data-recursive-block={id} data-layout-row={rowOf.get(id)} className="scene-flat-divider" style={layout.dividerColors[id] ? ({ "--section": layout.dividerColors[id] } as React.CSSProperties) : undefined}>
                {organizing ? <>
                  <LayoutGrip id={id} label={label || "Seção"} order={blockOrder} disabled={savingLayout} drop={target => void dropModule(id, target)}/>
                  <input aria-label="Título do divisor" value={label} disabled={savingLayout} placeholder="Título da seção" onChange={e => {
                    const value = e.currentTarget.value;
                    adjust(current => ({ ...current, dividers: { ...current.dividers, [id]: value } }));
                  }}/>
                  <ModulePalette value={layout.dividerColors[id]} defaultColor="#8996aa" onChange={color => adjust(current => ({ ...current, dividerColors: { ...current.dividerColors, [id]: color } }))} onReset={() => adjust(current => { const dividerColors = { ...current.dividerColors }; delete dividerColors[id]; return { ...current, dividerColors }; })} />
                  <Button variant="ghost" aria-label={"Remover divisor " + (label || "Seção")} onClick={() => adjust(current => removeDivider(current, id))}>Remover</Button>
                </> : <h3>
                  <button type="button" className="scene-fold" aria-expanded={!collapsed} onClick={() => onCollapse?.(id)}>
                    <span>{label.trim() || "Seção"}</span>
                    <span className="scene-divider-meta">
                      {collapsed && <small>{count} {count === 1 ? "cartão" : "cartões"}</small>}
                      <UiIcon name="chevron" className="scene-fold-chevron" />
                    </span>
                  </button>
                </h3>}
              </section>;
            });
          }
        })()}
      </div>
    </div>
  );
}
function NetWorkspace({scene, roster, director, change, write, reveal}: {
  scene: Scene; roster: Roster; director: boolean;
  change: (m: Card, k: Key) => Send; write: (m: Card) => WriteNode;
  reveal?: (m: Card) => void;
}) {
  const networks = scene.modules?.filter(m => m.kind === "net") ?? [];
  const [selected, select] = useState("");
  const [infoOpen, showInfo] = useState(false);
  const root = useRef<HTMLDivElement>(null);
  const m = networks.find(n => n.id === selected) ?? networks[0];
  useEffect(() => {
    const el = root.current;
    if (!el) return;
    const resize = () => {
      if (!el.getClientRects().length) return;
      const h = window.visualViewport?.height ?? window.innerHeight;
      const nav = document.querySelector(".mesa-nav");
      const rect = nav?.getBoundingClientRect();
      const bottom = rect && getComputedStyle(nav!).position === "fixed" && rect.width > rect.height && rect.bottom >= h - 24 && rect.top > el.getBoundingClientRect().top ? Math.max(0, h - rect.top) : 0;
      el.style.height = Math.max(240,h - Math.max(0,el.getBoundingClientRect().top) - bottom - 8) + "px";
    };
    resize();
    const observer = new ResizeObserver(resize);
    if (el.parentElement) observer.observe(el.parentElement);
    window.addEventListener("resize",resize);
    window.visualViewport?.addEventListener("resize",resize);
    return () => { observer.disconnect(); window.removeEventListener("resize",resize); window.visualViewport?.removeEventListener("resize",resize); };
  }, []);
  if (!m) return null;
  return <div className="net-workspace" ref={root}>
    <div className="net-workspace-head">
      {networks.length > 1 ? <>
        <div className="net-workspace-tabs" role="group" aria-label="Redes disponíveis" data-many={networks.length > 3} data-overflow={networks.length > 7}>
          {networks.map(n => <button type="button" key={n.id} aria-pressed={n.id === m.id} title={n.name} onClick={() => select(n.id)}>
            <span className="net-tab-icon" aria-hidden="true">{n.icon ? <Icon value={n.icon} /> : <Emblem kind={n.kind} />}</span>
            <span>{n.name}</span>
          </button>)}
        </div>
        <Select className="net-workspace-tabs-fallback" aria-label="Rede" value={m.id} onChange={e=>select(e.target.value)}>{networks.map(n=><option key={n.id} value={n.id}>{n.name}</option>)}</Select>
      </> : <strong>{m.name}</strong>}
      {reveal && <button type="button" onClick={()=>reveal(m)} aria-label={m.visible ? "Ocultar rede" : "Revelar rede"}><UiIcon name={m.visible ? "eye" : "eye-off"}/></button>}
      {m.description && <button type="button" aria-expanded={infoOpen} onClick={()=>showInfo(v=>!v)}>Informações</button>}
    </div>
    {infoOpen && <div className="net-workspace-info"><SceneFact m={m} field="description"/></div>}
    <div className="net-workspace-canvas"><Suspense fallback={<p>Abrindo mapa…</p>}>
      <Network key={m.id} memory={roster.sheets.scope} moduleId={m.id} seq={scene.seq} graph={m as Graph} director={director} write={m.control ? write(m) : undefined}/>
    </Suspense></div>
    {m.states.trace && <div className="net-workspace-trace"><LiveState field="trace" state={m.states.trace} send={change(m,"trace")}/></div>}
  </div>;
}
function LiveModuleEditor({ module, roster, busy, error, close, patch, submit, editing = false, modelEdit = false, liveBreathLoss = 0 }: {
  module: Module;
  roster: Roster;
  busy: boolean;
  error: string;
  close: () => void;
  patch: (value: Partial<Module>) => void;
  submit: () => void;
  editing?: boolean;
  modelEdit?: boolean;
  liveBreathLoss?: number;
}) {
  return (
    <Panel title={modelEdit && module.fragment === "ability" ? "Editar capacidade" : (modelEdit ? "Editar modelo · " : editing ? "Editar " : "Adicionar ") + titles[module.kind]} close={() => { if (!busy) close(); }}>
      <form className="scene-form" onSubmit={e => { e.preventDefault(); submit(); }}>
        <fieldset disabled={busy}>
          <Configure liveAdd modelEdit={modelEdit} editing={editing} liveBreathLoss={liveBreathLoss} m={module} roster={roster} people={roster.people} remove={close} patch={patch} />
          {error && <p role="alert">{error}</p>}
          <button type="submit" className="accent">{modelEdit ? "Salvar modelo" : editing ? "Salvar alterações" : "Adicionar à cena"}</button>
        </fieldset>
      </form>
    </Panel>
  );
}

export default function Scenes(
  { director, people, active, onDirty, destination, openNet, sheets, own }: {
    sheets: Store;
    own: string | null;
    openNet: () => void;
    destination: { page: "net" | "live" | "prepare" };
    onDirty?: (dirty: boolean) => void;
    director: boolean;
    people: Member[];
    active: boolean;
  },
) {
  const roster: Roster = {
    sheets,
    own,
    director,
    people: people.filter((p) => p.status !== "archived"),
  };
  const [selectedModule, selectModule] = useState<string>();
  function focusModule(id: string) {
    selectModule(id);
    requestAnimationFrame(() => {
      const card = document.getElementById("module-" + id);
      card?.scrollIntoView({ block: "start" });
      card?.querySelector<HTMLElement>(
        ".module-edit input:not([type=checkbox]), .module-edit select",
      )?.focus({ preventScroll: true });
    });
  }
  const [target, attach] = useState<Module>();
  const [models, browse] = useState<Module | true>();
  const [addition, add] = useState<Module>();
  const [liveEdit, setLiveEdit] = useState<{ module: Module; revision: number }>();
  const [networkCopy, setNetworkCopy] = useState<{
    moduleId: string;
    revision: number;
    seq: number;
    copy: string;
    name: string;
  }>();
  const additionSource = useRef<string | undefined>(undefined);
  const [scene, show] = useState<Scene>(),
    [library, list] = useState<Draft[]>([]),
    [draft, choose] = useState<Draft>(),
    [preview, project] = useState<Scene>();
  // Shared layout comes from the authorized scene snapshot; local storage is only a
  // legacy import fallback and personal divider-collapse preference.
  const layoutKey = scene?.source ? "source:" + scene.source : "scene:" + (scene?.sceneKey ?? "live");
  const storageKey = "mnemosyne:scene-layout:v1:" + JSON.stringify([campaign(), sheets.scope, own, layoutKey]);
  const collapseKey = "mnemosyne:scene-fold:v1:" + JSON.stringify([campaign(), sheets.scope, own, layoutKey]);
  const [collapsedByScene, setCollapsedByScene] = useState(() => new Map<string, string[]>());
  const collapsed = collapsedByScene.get(collapseKey) ?? read<string[]>(collapseKey, []);
  const legacyLayout = director && scene ? decodeLayout(read<unknown>(storageKey, null)) : undefined;
  const sharedLayout = scene?.layout ? decodeLayout({ version: 1, ...scene.layout }) : undefined;
  const layoutData = sharedLayout ?? (scene && scene.layoutVersion === 0 ? legacyLayout : undefined);
  const appliedLayout: SceneLayout | undefined = layoutData
    ? { tree: layoutData.tree, dividers: layoutData.dividers, dividerColors: layoutData.dividerColors, collapsed }
    : undefined;
  function toggleLocalCollapse(id: string) {
    if (!appliedLayout || !Object.hasOwn(appliedLayout.dividers, id)) return;
    const next = appliedLayout.collapsed.includes(id)
      ? appliedLayout.collapsed.filter(key => key !== id)
      : [...appliedLayout.collapsed, id];
    if (!persist(collapseKey, next)) { fail("Não foi possível salvar o recolhimento neste navegador."); return; }
    setCollapsedByScene(previous => new Map(previous).set(collapseKey, next));
  }
  async function setSceneLayout(value?: SceneLayout): Promise<boolean> {
    if (!director || !scene) return false;
    const resolved = value ? resolveLayout([{ ids: (scene.modules ?? []).map(m => m.id) }], value) : undefined;
    const payload = resolved ? decodeLayout({ version: 1, ...resolved }) : undefined;
    if (value && !payload) { fail("Organização inválida. O rascunho foi preservado."); return false; }
    try {
      const savedVersion = await rpc<number>("set_scene_layout", {
        p_revision: scene.revision,
        p_version: scene.layoutVersion ?? 0,
        p_layout: payload ? { tree: payload.tree, dividers: payload.dividers, dividerColors: payload.dividerColors } : null,
      });
      // RPC success is definitive: updating the screen is a separate operation.
      // Preserve the confirmed result locally even when the follow-up GET fails.
      persist(storageKey, undefined);
      show(current => current && current.source === scene.source && current.revision === scene.revision
        ? { ...current, layout: payload
          ? { tree: payload.tree, dividers: payload.dividers, dividerColors: payload.dividerColors } : undefined,
          layoutVersion: savedVersion }
        : current);
      fail("");
      try {
        await refresh();
        tell("Organização salva.");
      } catch {
        // The database committed. Do not report this as a save failure or retry it.
        tell("Organização salva no banco. A atualização automática está pendente.");
      }
      return true;
    } catch (e) {
      fail(message(e));
      await refresh().catch(() => {});
      return false;
    }
  }
  const [mode, tab] = useState<"live" | "library" | "edit" | "preview">("live"),
    [busy, lock] = useState(false),
    [dirty, mark] = useState(false);
  usePending(
    sheets,
    "Operação de cena",
    !!addition || !!liveEdit || !!models || !!networkCopy || busy,
  );
  const [issue, warn] = useState(""),
    [notice, tell] = useState(""),
    [error, fail] = useState("");
  const [conflict, setConflict] = useState(false);
  useEffect(() => {
    onDirty?.(dirty);
    return () => onDirty?.(false);
  }, [dirty, onDirty]);
  const prefix = "mn.scene." + sheets.scope + ".";
  const localKey = (d: Draft) => prefix + tabId + "." + d.id;
  const [recovery, records] = useState<string[]>([]);
  const [auto, autoSet] = useState("");
  const writing = useRef(false);
  const latest = useRef(draft);
  latest.current = draft;
  useEffect(() => {
    if (!director || mode !== "library") return;
    const scan = () => {
      try {
        records(
          Object.keys(localStorage).filter((k) => k.startsWith(prefix)).sort(),
        );
      } catch {
        warn("Sem armazenamento local.");
      }
    };
    scan();
    window.addEventListener("storage", scan);
    return () => window.removeEventListener("storage", scan);
  }, [mode, director, prefix]);
  useEffect(() => {
    if (!dirty || !draft || !director) return;
    const ok = persist(localKey(draft), draft);
    autoSet(ok ? "Salvo neste navegador" : "Sem cópia local");
    if (mode !== "edit" || conflict || busy || !draft.name.trim()) return;
    let stopped = false;
    async function save(snapshot: Draft) {
      if (stopped || latest.current !== snapshot) return;
      if (!navigator.onLine) {
        autoSet(ok ? "Cópia local · sincronização pendente" : "Sem cópia local");
        // Keep the autosave alive until the connection returns, even if
        // the director makes no further changes to this draft.
        timer = setTimeout(() => save(snapshot), 5000);
        return;
      }
      if (document.querySelector(".composer :invalid") || snapshot.modules.some(m => m.kind === "image" && !m.image)) return;
      if (writing.current) {
        timer = setTimeout(() => save(snapshot), 500);
        return;
      }
      writing.current = true;
      autoSet("Salvando…");
      try {
        const d = await rpc<Draft>("save_scene", {
          p_id: snapshot.id,
          p_version: snapshot.version,
          p_name: snapshot.name,
          p_modules: snapshot.modules,
          p_notes: snapshot.notes,
        });
        libraryRequest.current++;
        list((items) => [d, ...items.filter((x) => x.id !== d.id)]);
        if (latest.current === snapshot) {
          persist(localKey(snapshot), undefined);
          choose(d);
          mark(false);
          autoSet("");
        } else {choose((current) =>
            current?.id === d.id && current.version === snapshot.version
              ? { ...current, version: d.version }
              : current
          );}
      } catch (e) {
        if (latest.current?.id === snapshot.id) {
          autoSet(
            ok ? "Cópia local · sincronização pendente" : "Falha ao salvar",
          );
          if (/rascunho (mudou|alterado)/i.test(message(e))) {
            setConflict(true);
            fail(message(e));
          } else if (!stopped) timer = setTimeout(() => save(snapshot), 15000);
        }
      } finally {
        writing.current = false;
      }
    }
    let timer = setTimeout(() => save(draft), 5000);
    return () => {
      stopped = true;
      clearTimeout(timer);
    };
  }, [draft, dirty, mode, busy, conflict, director]);
  useEffect(() => {
    if (!active || mode !== "edit") return;
    const save = (e: KeyboardEvent) => {
      if (
        !e.isComposing && (e.ctrlKey || e.metaKey) &&
        e.key.toLowerCase() === "s" && !document.querySelector("dialog[open]")
      ) {
        e.preventDefault();
        document.querySelector<HTMLFormElement>(".composer")?.requestSubmit();
      }
    };
    window.addEventListener("keydown", save);
    return () => window.removeEventListener("keydown", save);
  }, [active, mode]);
  const seen = useRef(-1);
  const snapshotRequest = useRef(0);
  const snapshotSettled = useRef(0);
  const refresh = useCallback(async () => {
    const request = ++snapshotRequest.current;
    try {
      const s = await rpc<Scene>("scene_snapshot");
      if (request < snapshotSettled.current || s.seq < seen.current) return;
      snapshotSettled.current = request;
      seen.current = s.seq;
      show(s);
      warn("");
    } catch (e) {
      // A request overtaken by a newer response cannot invalidate that response.
      if (request < snapshotSettled.current) return;
      snapshotSettled.current = request;
      // Keep the last confirmed projection only for transport failures.
      // Authorization and other server rejections must still clear it.
      if (message(e) !== "Sem resposta do servidor. Confira a conexão e tente novamente.") {
        show(undefined);
      }
      warn(message(e));
      throw e;
    }
  }, []);
  const libraryRequest = useRef(0);
  const reload = useCallback(
    async () => {
      const request = ++libraryRequest.current;
      const remote = await rpc<Draft[]>("scene_library");
      if (request === libraryRequest.current) list(remote);
      return remote;
    },
    [],
  );
  // A successful RPC has already committed. A separate read failure must
  // never be presented as if the mutation itself had failed.
  async function syncConfirmed(notice?: string, library = false) {
    const results = await Promise.allSettled(library ? [refresh(), reload()] : [refresh()]);
    const pending = "Alteração confirmada. Atualização da tela pendente.";
    if (results.some(result => result.status === "rejected")) {
      tell(notice ? notice + " Atualização da tela pendente." : pending);
    } else if (notice) tell(notice);
    else tell(previous => previous === pending ? "" : previous);
  }
  useEffect(() => {
    if (!active) {
      return;
    }
    let mounted = true;
    const update = () => {
      if (mounted) void refresh().catch(() => {});
    };
    const channel = db!.channel("active-scene").on("postgres_changes", {
      schema: "public",
      table: "scene_signal",
      event: "UPDATE",
    }, ({ new: signal }) => {
      if (signal.seq > seen.current) {
        seen.current = signal.seq;
        update();
      }
    }).subscribe((s) => {
      if (s === "SUBSCRIBED") update();
    });
    update();
    if (director) void reload().catch((e) => fail(message(e)));
    const id = setInterval(() => {
      if (!document.hidden) update();
    }, 15000);
    window.addEventListener("mn-sync", update);
    return () => {
      mounted = false;
      clearInterval(id);
      window.removeEventListener("mn-sync", update);
      void db!.removeChannel(channel);
    };
  }, [active, refresh, reload, director]);

  useEffect(() => {
    if (!dirty) return;
    const before = (e: BeforeUnloadEvent) => {
      e.preventDefault();
      e.returnValue = true;
    };
    window.addEventListener("beforeunload", before);
    return () => window.removeEventListener("beforeunload", before);
  }, [dirty]);
  const change = (m: Card, k: Key): Send => async (value, version) => {
    try {
      await rpc("change_scene_state", {
        p_revision: scene!.revision,
        p_module: m.id,
        p_field: k,
        p_value: value,
        p_version: version,
      });
    } catch (e) {
      await refresh().catch(() => {});
      throw e;
    }
    if (m.owner && k === "speed") await sheets.refresh();
    await syncConfirmed();
  };
  const write = (m: Card): WriteNode => async (n, update) => {
    try {
      await rpc("set_node_control", {
        p_revision: scene!.revision,
        p_module: m.id,
        p_node: n.id,
        p_version: n.version,
        p_key: update.key,
        p_value: update.value,
      });
    } catch (e) {
      await refresh().catch(() => {});
      throw e;
    }
    await syncConfirmed();
  };
  function navigate(where: typeof mode) {
    tab(where);
    tell("");
    fail("");
    window.scrollTo(0, 0);
  }
  async function removeScene(d: Draft) {
    if (busy || !scene) return;
    const live = scene.source === d.id;
    const question = live
      ? "Encerrar “" + d.name + "” para todos e excluir a cena e o rascunho?"
      : "Excluir a cena “" + d.name + "” e todos os seus módulos?";
    if (!await confirmAction(question + " Esta ação não pode ser desfeita.")) return;
    lock(true);
    fail("");
    tell("");
    try {
      await rpc("delete_scene", {
        p_id: d.id,
        p_version: d.version,
        p_live_seq: live ? scene.seq : null,
      });
      libraryRequest.current++;
      list((items) => items.filter((item) => item.id !== d.id));
      if (draft?.id === d.id) {
        choose(undefined);
        project(undefined);
        mark(false);
      }
      if (live) await syncConfirmed("Cena excluída.");
      else tell("Cena excluída.");
    } catch (e) {
      fail(message(e));
      await Promise.allSettled([reload(), refresh()]);
    } finally {
      lock(false);
    }
  }
  async function openLatest(id: string, copy = false) {
    if (busy) return;
    lock(true);
    try {
      const latest = (await reload()).find((d) => d.id === id);
      if (!latest) throw Error("Não encontrei esse rascunho na biblioteca.");
      edit(latest, copy);
    } catch (e) {
      fail(message(e));
    } finally {
      lock(false);
    }
  }
  const past = useRef<Draft[]>([]),
    future = useRef<Draft[]>([]),
    stamp = useRef(0);
  useEffect(() => {
    if (!active || mode !== "edit" || !draft || busy) return;
    const shortcut = (e: KeyboardEvent) => {
      if (
        e.isComposing || !(e.metaKey || e.ctrlKey) ||
        !["z", "y"].includes(e.key.toLowerCase()) ||
        document.querySelector("dialog[open]") ||
        (e.target instanceof Element &&
          e.target.closest("input,textarea,select,[contenteditable=true]")) ||
        window.getSelection()?.toString()
      ) return;
      e.preventDefault();
      moveDraft(e.shiftKey || e.key.toLowerCase() === "y");
    };
    function moveDraft(redo: boolean) {
      if (!draft) return;
      const from = redo ? future : past, to = redo ? past : future;
      const d = from.current.pop();
      if (d && d.id === draft.id) {
        to.current.push(draft);
        choose({ ...d, version: draft.version });
        mark(true);
        stamp.current = 0;
        window.dispatchEvent(new CustomEvent("mn-draft-history", { detail: { undo: past.current.length > 0, redo: future.current.length > 0, highlight: redo ? "undo" : "redo" } }));
      }
    }
    const mobile = (e: Event) => moveDraft((e as CustomEvent<boolean>).detail);
    window.addEventListener("keydown", shortcut);
    window.addEventListener("mn-draft-undo", mobile);
    return () => {
      window.removeEventListener("keydown", shortcut);
      window.removeEventListener("mn-draft-undo", mobile);
    };
  }, [active, mode, draft, busy]);
  async function edit(saved: Draft, copy = false) {
    const d = { ...saved, modules: saved.modules.map(moduleContent) };
    if (dirty && !await confirmAction("Descartar as alterações não salvas?")) return;
    if (dirty && draft) persist(localKey(draft), undefined);
    past.current = [];
    future.current = [];
    stamp.current = 0;
    setConflict(false);
    choose(
      copy
        ? {
          ...d,
          id: uid(),
          name: (d.name + " · Cópia").slice(0, 160),
          version: 0,
          modules: d.modules.map((m) => ({
            ...m,
            id: uid(),
            allow: {},
            ...(m.kind === "net" ? cloneGraph(m as Graph) : {}),
          })),
        }
        : d,
    );
    selectModule(
      !copy && d.modules.length === 1 && d.modules[0].kind === "net"
        ? d.modules[0].id
        : undefined,
    );
    mark(copy || !d.version);
    navigate("edit");
  }
  function patch(p: Partial<Draft>) {
    if (
      draft &&
      (Date.now() - stamp.current > 550 ||
        p.modules?.length !== draft.modules.length)
    ) {
      past.current.push(draft);
      if (past.current.length > 30) past.current.shift();
    }
    stamp.current = Date.now();
    future.current = [];
    window.dispatchEvent(new CustomEvent("mn-draft-history", { detail: { undo: past.current.length > 0, redo: false, highlight: "undo" } }));
    choose((d) => ({ ...d!, ...p }));
    mark(true);
    tell("");
    if (!conflict) fail("");
  }
  async function act(
    operation: "save" | "preview" | "publish" | "copy" | "publish-now",
  ) {
    if (!draft || busy) return;
    if (writing.current) {
      tell("Salvamento em andamento. Aguarde a confirmação.");
      return;
    }
    if (operation !== "publish") {
      const companions = new Set<string>();
      for (const m of draft.modules) {
        if (m.kind !== "companion") continue;
        const key = m.owner + "/" + m.ref;
        if (companions.has(key)) {
          focusModule(m.id);
          return fail("Esse companheiro já está na cena.");
        }
        companions.add(key);
      }
      if (!draft.name.trim()) {
        document.querySelector<HTMLInputElement>(".scene-basics input")
          ?.focus();
        return fail("Preencha o nome da cena.");
      }
      for (const [i, m] of draft.modules.entries()) {
        if (!m.name.trim()) {
          focusModule(m.id);
          return fail(
            "Módulo " + (i + 1) + " · Preencha " + names[m.kind] + ".",
          );
        }
        if (m.kind === "net" && m.nodes?.some((n) => !n.name.trim())) {
          focusModule(m.id);
          return fail(
            m.name + " · Há um nó sem nome. Use Corrigir título no mapa.",
          );
        }
      }
    }
    lock(true);
    fail("");
    tell("");
    try {
      if (operation === "publish") {
        if (!preview || preview.seq !== scene?.seq) {
          throw Error("A mesa mudou. Atualize a prévia antes de publicar.");
        }
        await rpc("publish_scene", {
          p_id: draft.id,
          p_version: draft.version,
          p_seq: preview.seq,
        });
        navigate("live");
        show(undefined);
        await refresh().catch(() => {});
        tell("Cena publicada.");
        return;
      }
      if (draft.modules.some(m => m.kind === "image" && !m.image)) throw Error("Selecione e aplique a imagem de cada módulo de imagem antes de salvar a cena.");
      let d = draft;
      if (operation === "copy") {
        d = {
          ...d,
          id: uid(),
          name: (d.name + " · Cópia").slice(0, 160),
          version: 0,
          modules: d.modules.map((m) => ({
            ...m,
            id: uid(),
            allow: {},
            ...(m.kind === "net" ? cloneGraph(m as Graph) : {}),
          })),
        };
      }
      if (dirty || !d.version || operation === "copy") {
        d = await rpc<Draft>("save_scene", {
          p_id: d.id,
          p_version: d.version,
          p_name: d.name,
          p_modules: d.modules,
          p_notes: d.notes,
        });
        setConflict(false);
        persist(localKey(draft), undefined);
        choose(d);
        mark(false);
        libraryRequest.current++;
        list((items) => [d, ...items.filter((item) => item.id !== d.id)]);
      }
      if (operation === "preview" || operation === "publish-now") {
        const snapshot = await rpc<Scene>("scene_snapshot", {
          p_preview: d.id,
        });
        if (
          snapshot.draftVersion !== undefined &&
          snapshot.draftVersion !== d.version
        ) {
          throw Error(
            "O rascunho mudou. Reabra a versão salva para conferir as alterações.",
          );
        }
        if (operation === "publish-now") {
          if (await confirmAction("Publicar “" + d.name + "” na mesa?")) {
            await rpc("publish_scene", {
              p_id: d.id,
              p_version: d.version,
              p_seq: snapshot.seq,
            });
            navigate("live");
            await refresh().catch(() => {});
            tell("Cena publicada.");
          }
          return;
        }
        project(snapshot);
        navigate("preview");
        await refresh();
      } else {
        tell("Rascunho salvo.");
        void refresh().catch(() => {});
      }
    } catch (e) {
      fail(message(e));
      if (/rascunho (mudou|alterado)/i.test(message(e))) setConflict(true);
      if (operation === "publish") void refresh().catch(() => {});
    } finally {
      lock(false);
    }
  }
  async function publishDraft(d: Draft) {
    if (busy || dirty || !await confirmAction("Publicar “" + d.name + "” na mesa?")) return;
    lock(true);
    fail("");
    try {
      const snapshot = await rpc<Scene>("scene_snapshot", { p_preview: d.id });
      await rpc("publish_scene", {
        p_id: d.id,
        p_version: d.version,
        p_seq: snapshot.seq,
      });
      navigate("live");
      await refresh().catch(() => {});
      tell("Cena publicada.");
    } catch (e) {
      fail(message(e));
    } finally {
      lock(false);
    }
  }
  async function linkVehicle(id: string, owner?: string) {
    if (!scene || busy || dirty) return;
    lock(true);
    fail("");
    tell("");
    try {
      await rpc("link_chase_vehicle", {
        p_revision: scene.revision,
        p_module: id,
        p_owner: owner ?? null,
      });
      await syncConfirmed(owner ? "Veículo vinculado." : "Velocidade manual restaurada.", true);
    } catch (e) {
      fail(message(e));
      void refresh().catch(() => {});
    } finally {
      lock(false);
    }
  }
  async function openLiveEdit(m: Card) {
    if (!director || !scene || busy || dirty) return;
    lock(true);
    fail("");
    try {
      const module = await rpc<Module>("live_module_config", { p_revision: scene.revision, p_module: m.id });
      setLiveEdit({ module, revision: scene.revision });
    } catch (e) { fail(message(e)); }
    finally { lock(false); }
  }
  async function saveLiveEdit() {
    if (!director || !liveEdit || busy) return;
    lock(true);
    fail("");
    try {
      await rpc("edit_live_module", { p_revision: liveEdit.revision, p_module: liveEdit.module.id, p_config: liveEdit.module });
      setLiveEdit(undefined);
      await syncConfirmed("Módulo atualizado.", true);
    } catch (e) { fail(message(e)); }
    finally { lock(false); }
  }
  async function addLive() {
    if (!scene || busy || !addition) return;
    if (addition.kind === "image" && !addition.image) { fail("Selecione e aplique a imagem antes de adicionar o módulo."); return; }
    if (!scene.source || scene.source !== additionSource.current) {
      fail("A cena mudou em outra janela. Cancele e confira a cena ativa.");
      return;
    }
    lock(true);
    fail("");
    tell("");
    try {
      await rpc("add_scene_ally", {
        p_revision: scene.revision,
        p_module: addition,
      });
      add(undefined);
      await syncConfirmed(
        ["npc", "companion"].includes(addition.kind)
          ? "Aliado adicionado à cena."
          : "Módulo adicionado à cena.",
        true,
      );
    } catch (e) {
      fail(message(e));
    } finally {
      lock(false);
    }
  }
  async function duplicateLive(m: Card, mode: "initial" | "current" | "model") {
    if (!scene?.source || busy) return;
    if (mode === "current" && m.kind === "net") {
      fail("");
      setNetworkCopy({
        moduleId: m.id,
        revision: scene.revision,
        seq: scene.seq,
        copy: uid(),
        name: (m.name + " · Cópia").slice(0, 160),
      });
      return;
    }
    lock(true);
    fail("");
    additionSource.current = scene.source;
    try {
      const original = await rpc<Module>("module_source", {
        p_revision: scene.revision,
        p_module: m.id,
        p_current: mode === "current",
      });
      if (mode === "model") browse(original);
      else {add({
          ...instance(original, mode === "current" ? "current" : "fresh"),
          name: (original.name + " · Cópia").slice(0, 160),
        });}
    } catch (e) {
      fail(message(e));
    } finally {
      lock(false);
    }
  }
  async function copyProgress(form: FormData) {
    if (!networkCopy || busy) return;
    lock(true);
    fail("");
    try {
      await rpc("copy_live_network", {
        p_revision: networkCopy.revision,
        p_seq: networkCopy.seq,
        p_module: networkCopy.moduleId,
        p_copy: networkCopy.copy,
        p_visible: form.has("visible"),
        p_name: form.get("name"),
      });
      setNetworkCopy(undefined);
      await syncConfirmed("Rede duplicada.", true);
    } catch (e) {
      fail(message(e));
      void refresh().catch(() => {});
    } finally {
      lock(false);
    }
  }
  async function reveal(m: Card) {
    if (!scene || busy) return;
    lock(true);
    fail("");
    try {
      await rpc("reveal_module", {
        p_revision: scene.revision,
        p_module: m.id,
        p_visible: !m.visible,
      });
    } catch (e) {
      fail(message(e));
    } finally {
      await refresh().catch(() => {});
      lock(false);
    }
  }
  const current = scene?.source;
  const reopen = conflict && draft && (
    <button
      type="button"
      disabled={busy}
      onClick={() => openLatest(draft.id)}
    >
      Reabrir versão salva
    </button>
  );
  useEffect(() => {
    if (destination.page === "prepare" && director) {
      if (dirty) navigate("edit");
      else {
        navigate("library");
        void reload().catch((e) => fail(message(e)));
      }
    } else navigate("live");
  }, [destination.page]);
  const onlyNet = destination.page === "net";
  const privateMode = director && mode !== "live";
  const changed = preview?.seq !== scene?.seq;
  return (
    <div className={"scenes" + (onlyNet ? " net-page" : "")}>
      <div className="title">
        {!privateMode && scene?.name
          ? <span className="onair">Em jogo</span>
          : (
            <div>
              <span className="rule" />
              <h1>{privateMode ? "Preparar cena" : "Cena"}</h1>
            </div>
          )}
        {director && !onlyNet && (
          <div className="scene-toolbar" role="group" aria-label="Ações da cena">
            {current && !privateMode && (
              <>
                <div className="scene-toolbar-create">
                  <Select className="scene-improvise"
                    aria-label="Improvisar na cena"
                    value=""
                    disabled={busy}
                    onChange={(e) => {
                      const choice = e.target.value;
                      additionSource.current = current;
                      fail("");
                      if (choice === "model") {
                        browse(true);
                        return;
                      }
                      add(create(choice as Kind));
                    }}
                  >
                    <option value="" disabled>+ Improvisar</option>
                    {sections.filter((k) => !["npc", "companion"].includes(k))
                      .map((k) => <option key={k} value={k}>{titles[k]}</option>)}
                    <option value="model">Biblioteca de modelos</option>
                  </Select>
                  {(["npc", "companion"] as const).map((kind) => (
                    <Button variant="ghost"
                      aria-label={"+ " + titles[kind]}
                      key={kind}
                      disabled={busy}
                      onClick={() => {
                        fail("");
                        additionSource.current = current;
                        add(create(kind));
                      }}
                    >
                      <UiIcon name="plus" /> {titles[kind]}
                    </Button>
                  ))}
                </div>
                {addition && active && (
                  <LiveModuleEditor
                    module={addition}
                    roster={roster}
                    busy={busy}
                    error={error}
                    close={() => add(undefined)}
                    patch={p => add(current => current ? { ...current, ...p } : current)}
                    submit={() => void addLive()}
                  />
                )}
              </>
            )}
            <div className="scene-toolbar-nav">
              {current && !privateMode && (
                <Button variant="ghost"
                  type="button"
                  disabled={busy}
                  onClick={() => openLatest(current)}
                >
                  <UiIcon name="pencil" /> Editar rascunho
                </Button>
              )}
              <Button variant="secondary"
                type="button"
                disabled={busy}
                onClick={() => {
                  if (privateMode) {
                    navigate("live");
                    return;
                  }
                  if (dirty) {
                    navigate("edit");
                    return;
                  }
                  navigate("library");
                  void reload().catch((e) => fail(message(e)));
                }}
              >
                {privateMode
                  ? "Ao vivo"
                  : dirty
                  ? "Retomar edição"
                  : "Preparar cenas"}
                <UiIcon name="arrow-right" />
              </Button>
            </div>
          </div>
        )}
      </div>
      {issue && (
        <p role="alert">
          {issue}{" "}
          <button type="button" onClick={() => void refresh().catch(() => {})}>
            Reconectar
          </button>
        </p>
      )}
      {notice && mode !== "edit" && <p role="status">{notice}</p>}
      {error && mode !== "edit" && (
        <p role="alert">{error} {mode === "preview" && reopen}</p>
      )}
      {director && mode === "live" && liveEdit && (
        <LiveModuleEditor editing module={liveEdit.module} roster={roster} busy={busy} error={error}
          liveBreathLoss={Number(scene?.modules?.find(m => m.id === liveEdit.module.id)?.states.breath?.value ?? 0)}
          close={() => setLiveEdit(undefined)}
          patch={p => setLiveEdit(current => current ? { ...current, module: { ...current.module, ...p } } : current)}
          submit={() => void saveLiveEdit()} />
      )}
      {director && mode === "live" && scene?.unpublished && (
        <p className="sc-pending">
          Há alterações salvas que ainda não foram publicadas.
        </p>
      )}
      {mode === "live" && (scene?.name
        ? (
          <>
            {onlyNet && !scene.modules?.some((m) => m.kind === "net") && (<section className="sc-empty net-idle" style={{display:"grid",justifyItems:"center",gap:12,padding:"32px 16px",textAlign:"center"}}>
  <svg viewBox="0 0 120 90" width="120" height="90" aria-hidden="true">
    <g stroke="#65547f" strokeWidth="1.5" fill="none" strokeDasharray="4 5"><path d="M20 18 H60 V45 H100 M20 72 H60 V45"/></g>
    <g fill="#211b30" stroke="#65547f"><rect x="10" y="8" width="20" height="20" rx="3"/><rect x="10" y="62" width="20" height="20" rx="3"/><rect x="90" y="35" width="20" height="20" rx="3"/></g>
    <rect x="45" y="30" width="30" height="30" rx="4" fill="#30243f" stroke="#b49aef" strokeWidth="1.5"/>
    <path d="M54 39 L66 51 M66 39 L54 51" stroke="#b49aef" strokeWidth="2"/>
  </svg>
  <span style={{color:"#b49aef",fontSize:11,letterSpacing:2}}>● NET // DESCONECTADO</span>
  <h2 style={{margin:0}}>Nenhuma rede disponível</h2>
  <p style={{margin:0}}>Aguardando uma arquitetura NET.</p>
  <small style={{borderTop:"1px solid #42364f",paddingTop:12,letterSpacing:1,color:"#a59bb7"}}>INTERFACE NEURAL EM ESPERA</small>
</section>)}
            {onlyNet ? (scene.modules?.some(m => m.kind === "net") && <NetWorkspace scene={scene} roster={roster} director={director} change={change} write={write} reveal={director ? reveal : undefined}/>) : <Projection
              roster={roster}
              appliedLayout={appliedLayout}
              onCollapse={toggleLocalCollapse}
              onLayoutChange={director ? setSceneLayout : undefined}
              reveal={director ? reveal : undefined}
              duplicate={director && !onlyNet ? duplicateLive : undefined}
              editLive={director && !dirty ? openLiveEdit : undefined}
              link={director && !dirty ? linkVehicle : undefined}
              key={scene.sceneKey ?? scene.source ?? "live"}
              scene={onlyNet
                ? {
                  ...scene,
                  modules: scene.modules?.filter((m) => m.kind === "net"),
                }
                : scene}
              change={change}
              write={write}
              director={director}
              openNet={openNet}
            />}
          </>
        )
        : scene && (onlyNet ? (<section className="sc-empty net-idle" style={{display:"grid",justifyItems:"center",gap:12,padding:"32px 16px",textAlign:"center"}}>
  <svg viewBox="0 0 120 90" width="120" height="90" aria-hidden="true">
    <g stroke="#65547f" strokeWidth="1.5" fill="none" strokeDasharray="4 5"><path d="M20 18 H60 V45 H100 M20 72 H60 V45"/></g>
    <g fill="#211b30" stroke="#65547f"><rect x="10" y="8" width="20" height="20" rx="3"/><rect x="10" y="62" width="20" height="20" rx="3"/><rect x="90" y="35" width="20" height="20" rx="3"/></g>
    <rect x="45" y="30" width="30" height="30" rx="4" fill="#30243f" stroke="#b49aef" strokeWidth="1.5"/>
    <path d="M54 39 L66 51 M66 39 L54 51" stroke="#b49aef" strokeWidth="2"/>
  </svg>
  <span style={{color:"#b49aef",fontSize:11,letterSpacing:2}}>● NET // DESCONECTADO</span>
  <h2 style={{margin:0}}>Nenhuma rede disponível</h2>
  <p style={{margin:0}}>Aguardando uma arquitetura NET.</p>
  <small style={{borderTop:"1px solid #42364f",paddingTop:12,letterSpacing:1,color:"#a59bb7"}}>INTERFACE NEURAL EM ESPERA</small>
</section>) : (
          <section className="sc-empty">
            <h2>
              {onlyNet ? "Nenhuma rede publicada" : "Nenhuma cena publicada"}
            </h2>
            {director && !onlyNet
              ? (
                <button
                  type="button"
                  className="accent"
                  onClick={() => edit(fresh())}
                >
                  Criar cena
                </button>
              )
              : <p>A cena aparecerá aqui quando o Diretor publicar.</p>}
          </section>
        )))}
      {director && networkCopy && active && (
        <Panel
          title="Duplicar rede"
          close={() => {
            if (!busy) setNetworkCopy(undefined);
          }}
        >
          <form
            className="scene-form"
            onSubmit={(e) => {
              e.preventDefault();
              void copyProgress(new FormData(e.currentTarget));
            }}
          >
            <fieldset disabled={busy}>
              <label>
                Nome da cópia<input
                  name="name"
                  required
                  maxLength={160}
                  defaultValue={networkCopy.name}
                />
              </label>
              <p>
                Inclui Rastreio, acessos dos nós, Black ICE e marcadores.
                Selecione os jogadores autorizados depois.
              </p>
              <label className="sc-check">
                <input name="visible" type="checkbox" />Revelar cópia na cena
              </label>
              {error && <p role="alert">{error}</p>}
              <button className="accent" type="submit">
                Duplicar com progresso
              </button>
            </fieldset>
          </form>
        </Panel>
      )}
      {director && models && active && (
        <Models
          renderEditor={props => <LiveModuleEditor {...props} roster={roster} modelEdit />}
          source={models === true ? undefined : models}
          titles={titles}
          target={target?.kind === "enemy" || target?.kind === "net"
            ? target.kind
            : undefined}
          close={() => {
            attach(undefined);
            browse(undefined);
          }}
          insert={(m) => {
            if (privateMode && draft && mode === "edit") {
              if (target) {
                patch({
                  modules: draft.modules.map((v) =>
                    v.id !== target.id ? v : v.kind === "enemy"
                      ? {
                        ...v,
                        abilities: [
                          ...v.abilities ?? [],
                          ...m.abilities ??
                            (m.ability ? [{ name: "", effect: m.ability }] : []),
                        ],
                      }
                      : {
                        ...v,
                        nodes: [
                          ...v.nodes ?? [],
                          ...m.nodes?.filter((n) => n.type === "ice").map((
                            n,
                            j,
                          ) => ({
                            ...n,
                            x: Math.max(0, ...(v.nodes ?? []).map((p) => p.x)) +
                              350,
                            y: j * 280,
                          })) ?? [],
                        ],
                      }
                  ),
                });
                focusModule(target.id);
                return;
              }
              patch({ modules: [...draft.modules, m] });
              focusModule(m.id);
            } else if (!privateMode) add(m);
            else edit({ ...fresh(), modules: [m] });
          }}
        />
      )}
      {privateMode && mode === "library" && (
        <>
          {recovery.map((key) => {
            const d = read<Draft | null>(key, null);
            const valid = d && typeof d.name === "string" &&
              Array.isArray(d.modules) && d.modules.every((m) =>
                m && typeof m.id === "string" && typeof m.kind === "string" &&
                m.initial && m.allow
              );
            return (
              <div key={key} className="sc-row">
                <strong>
                  {valid ? d.name || "Rascunho sem nome" : "Cópia ilegível"}
                  {" "}
                  · local
                </strong>
                {valid && (
                  <button
                    type="button"
                    onClick={() => edit(d, true)}
                  >
                    Recuperar como cópia
                  </button>
                )}
                <button
                  type="button"
                  onClick={() =>
                    download("rascunho.json", localStorage.getItem(key))}
                >
                  Baixar
                </button>
                <button
                  type="button"
                  onClick={async () => {
                    if (
                      await confirmAction("Descartar esta cópia local?") &&
                      persist(key, undefined)
                    ) records((v) => v.filter((k) => k !== key));
                  }}
                >
                  Descartar
                </button>
              </div>
            );
          })}
          <div className="sc-row library-bar">
            <Button variant="secondary" onClick={() => browse(true)}>
              Biblioteca de modelos
            </Button>
            <h2>
              Rascunhos do Diretor <span>{library.length}</span>
            </h2>
            <Button variant="primary"
              onClick={() => edit(fresh())}
            >
              <UiIcon name="plus" /> Nova cena
            </Button>
          </div>
          {!library.length && (
            <div className="sc-empty">
              Crie uma cena para montar os módulos e conferir a prévia.
            </div>
          )}
          {library.map((d) => (
            <div className="library-item" key={d.id}>
              <div>
                <strong>{d.name}</strong>
                <div className="module-tags">
                  {sections.map((kind) => {
                    const count = d.modules.filter((m) =>
                      m.kind === kind
                    ).length;
                    return count
                      ? (
                        <span key={kind} className={kind}>
                          <Emblem kind={kind} />
                          {count} {count === 1 ? titles[kind] : headings[kind]}
                        </span>
                      )
                      : null;
                  })}
                </div>
                <small>
                  {d.modules.length}{" "}
                  {d.modules.length === 1 ? "módulo" : "módulos"}
                  {scene?.source === d.id
                    ? scene.unpublished
                      ? " · Publicação pendente"
                      : " · Em jogo"
                    : ""}
                </small>
              </div>
              <div className="sc-row">
                <Button variant="ghost"
                  disabled={busy}
                  onClick={() => openLatest(d.id, true)}
                >
                  Duplicar
                </Button>
                <Button variant="secondary"
                  disabled={busy}
                  onClick={() => openLatest(d.id)}
                >
                  Editar
                </Button>
                <Button variant="ghost"
                  disabled={busy || dirty}
                  onClick={() => void publishDraft(d)}
                >
                  Publicar
                </Button>
                <Button variant="danger"
                  className="delete-scene"
                  disabled={busy || !scene}
                  onClick={() => void removeScene(d)}
                >
                  Excluir
                </Button>
              </div>
            </div>
          ))}
        </>
      )}
      {privateMode && mode === "edit" && draft && (
        <form
          className="scene-form composer"
          noValidate
          onSubmit={(e) => {
            e.preventDefault();
            // Open a collapsed module before displaying its native validation message.
            const field = e.currentTarget.querySelector<
              HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement
            >("input:invalid,select:invalid,textarea:invalid");
            if (field) {
              const id = field.closest<HTMLElement>("[data-module]")?.dataset
                .module;
              if (id) selectModule(id);
              fail("Confira o campo indicado antes de salvar a cena.");
              requestAnimationFrame(() => {
                field.focus();
                field.reportValidity();
              });
              return;
            }
            const intent = (e.nativeEvent as SubmitEvent).submitter
              ?.getAttribute("value");
            void act(
              intent === "preview" || intent === "copy" ||
                intent === "publish-now"
                ? intent
                : "save",
            );
          }}
        >
          <fieldset disabled={busy}>
            <div className="scene-basics">
              <div className="sc-row">
                <button
                  aria-label="Rascunhos"
                  type="button"
                  onClick={async () => {
                    if (
                      !dirty || await confirmAction("Descartar as alterações não salvas?")
                    ) {
                      persist(localKey(draft), undefined);
                      mark(false);
                      navigate("library");
                      void reload().catch((e) => fail(message(e)));
                    }
                  }}
                >
                  Rascunhos
                </button>
                <small className={dirty ? "draft-unsaved" : "draft-saved"}>
                  {dirty ? auto || "Alterações não salvas" : "Salvo"}{" "}
                  · Só Diretor
                </small>
              </div>
              <Text
                title="Nome da cena"
                value={draft.name}
                set={(name) => patch({ name })}
                required
                limit={160}
              />
              <Text
                title="Notas privadas da cena"
                long
                value={draft.notes}
                set={(notes) => patch({ notes })}
              />
            </div>
            <div className="composer-body">
              <aside className="module-palette" id="module-menu">
                <h3>Adicionar módulo</h3>
                <Button variant="secondary" onClick={() => browse(true)}>
                  Usar modelo
                </Button>
                <div className="sc-tools">
                  {sections.map((kind) => (
                    <button
                      type="button"
                      key={kind}
                      className={kind}
                      aria-label={"+ " + titles[kind]}
                      onClick={() => {
                        const next = create(kind);
                        patch({ modules: [...draft.modules, next] });
                        focusModule(next.id);
                      }}
                    >
                      <Emblem kind={kind} />
                      {titles[kind]}
                      <span aria-hidden="true">+</span>
                    </button>
                  ))}
                </div>
                {!!draft.modules.length && (
                  <div className="scene-outline">
                    <h3>
                      Nesta cena <span>{draft.modules.length}</span>
                    </h3>
                    {sections.flatMap((kind) =>
                      draft.modules.filter((m) => m.kind === kind).map((m) => (
                        <button
                          type="button"
                          key={m.id}
                          className={kind}
                          aria-current={selectedModule === m.id}
                          onClick={() => focusModule(m.id)}
                        >
                          <Emblem kind={kind} />
                          <span>{m.name || titles[kind]}</span>
                          {!m.visible && <small>Só Diretor</small>}
                        </button>
                      ))
                    )}
                  </div>
                )}
              </aside>
              <div className="module-stack">
                {!draft.modules.length && (
                  <div className="composer-empty">
                    <svg
                      viewBox="0 0 64 64"
                      width="64"
                      height="64"
                      aria-hidden="true"
                      fill="none"
                      stroke="currentColor"
                      strokeWidth="2"
                    >
                      <path d="M6 18 32 6 58 18 32 30Z M6 30 32 42 58 30M6 42 32 54 58 42" />
                    </svg>
                    <h2>Monte a cena</h2>
                    <p>
                      Escolha um módulo para começar. Confira a visão dos
                      jogadores na prévia antes de publicar.
                    </p>
                  </div>
                )}
                {sections.map((kind) => {
                  const items = draft.modules.filter((m) => m.kind === kind);
                  if (!items.length) return null;
                  return (
                    <section
                      key={kind}
                      className={"module-section " + kind + "-section"}
                    >
                      <h3>
                        {headings[kind]} <span>{items.length}{kind === "hack" ? (items.length === 1 ? " alvo" : " alvos") : ""}</span>
                      </h3>
                      <div className={kind === "hack" ? "quickhack-targets quickhack-edit" : "scene-section-items"}>
                      {items.map((m) => (
                        <div key={m.id}>
                          <Configure
                            menu={m.kind !== "companion" && (
                              <ModuleMenu name={m.name || titles[m.kind]}>
                                <button
                                  type="button"
                                  onClick={() => {
                                    const next = instance(m);
                                    next.name = (m.name + " · Cópia").slice(
                                      0,
                                      160,
                                    );
                                    patch({
                                      modules: [...draft.modules, next],
                                    });
                                    focusModule(next.id);
                                  }}
                                >
                                  Duplicar módulo
                                </button>
                                <button type="button" onClick={() => browse(m)}>
                                  Salvar modelo
                                </button>
                                {["enemy", "net"].includes(m.kind) && (
                                  <button
                                    type="button"
                                    onClick={() => {
                                      attach(m);
                                      browse(true);
                                    }}
                                  >
                                    {m.kind === "enemy"
                                      ? "Inserir capacidades do modelo"
                                      : "Inserir Black ICE do modelo"}
                                  </button>
                                )}
                                {m.abilities?.map((a, i) => (
                                  <button
                                    key={i}
                                    type="button"
                                    onClick={() =>
                                      browse({
                                        ...create("enemy"),
                                        fragment: "ability",
                                        color: a.color || m.color,
                                        capacity: 1,
                                        name: a.name || m.name,
                                        abilities: [a],
                                        ability: "",
                                      })}
                                  >
                                    Salvar capacidade · {a.name || i + 1}
                                  </button>
                                ))}
                                {m.nodes?.filter((n) => n.type === "ice").map(
                                  (n) => (
                                    <button
                                      key={n.id}
                                      type="button"
                                      onClick={() =>
                                        browse({
                                          ...create("net"),
                                          fragment: "ice",
                                          icon: n.icon,
                                          color: n.color,
                                          name: n.name,
                                          nodes: [n],
                                          edges: [],
                                        })}
                                    >
                                      Salvar Black ICE · {n.name}
                                    </button>
                                  ),
                                )}
                              </ModuleMenu>
                            )}
                            expanded={selectedModule === m.id}
                            toggle={() =>
                              selectedModule === m.id
                                ? selectModule(undefined)
                                : selectModule(m.id)}
                            roster={roster}
                            key={m.id}
                            m={m}
                            people={people.filter((p) =>
                              p.status !== "archived"
                            )}
                            patch={(v) =>
                              patch({
                                modules: draft.modules.map((x) =>
                                  x.id === m.id ? { ...x, ...v } : x
                                ),
                              })}
                            remove={async () => {
                              if (await confirmAction("Remover este módulo do rascunho?")) {
                                patch({
                                  modules: draft.modules.filter((x) =>
                                    x.id !== m.id
                                  ),
                                });
                              }
                            }}
                          />
                        </div>
                      ))}
                      {kind === "hack" && <Button variant="ghost" className="quickhack-add" onClick={() => {
                        const next = create("hack");
                        patch({ modules: [...draft.modules, next] });
                        focusModule(next.id);
                      }}><UiIcon name="plus" /> Adicionar alvo</Button>}
                      </div>
                    </section>
                  );
                })}
              </div>
            </div>
            <div className="sc-save">
              {error && <p role="alert">{error}</p>}
              {notice && (
                <>
                  <p role="status">{notice}</p>
                  <small>
                    Para mostrar as mudanças à mesa, abra a prévia e escolha
                    Publicar cena.
                  </small>
                </>
              )}
              <div className="sc-row">
                <small className="draft-count">
                  {draft.modules.filter((m) => m.visible).length} de{" "}
                  {draft.modules.length} na prévia
                </small>
                <button
                  type="button"
                  className="jump-tools"
                  aria-label="Adicionar módulo"
                  aria-controls="module-menu"
                  onClick={() => {
                    const menu = document.getElementById("module-menu");
                    menu?.scrollIntoView({ block: "start" });
                    menu?.querySelector("button")?.focus({
                      preventScroll: true,
                    });
                  }}
                >
                  +
                </button>
                <Button type="submit" value="save">Salvar rascunho</Button>
                {reopen}
                {conflict && (
                  <button type="submit" value="copy">
                    Salvar cópia
                  </button>
                )}
                <Button variant="primary" type="submit" value="preview">
                  Prévia dos jogadores
                </Button>
                <Button type="submit" value="publish-now">Publicar</Button>
              </div>
            </div>
          </fieldset>
        </form>
      )}
      {privateMode && mode === "preview" && preview && (
        <>
          <div className="preview-panel">
            <b>Prévia dos jogadores</b>
            <p>
              {changed
                ? "A mesa mudou. Atualize a prévia."
                : scene?.source === draft?.id
                ? "Os valores em jogo serão preservados nos módulos mantidos."
                : "Publicar substitui a cena ativa e usa os valores iniciais deste rascunho."}
            </p>
            <div className="sc-row">
              <Button variant="ghost"
                disabled={busy}
                onClick={() => navigate("edit")}
              >
                Voltar à edição
              </Button>
              {conflict ? null : changed
                ? (
                  <Button variant="secondary"
                    disabled={busy}
                    onClick={() => act("preview")}
                  >
                    Atualizar prévia
                  </Button>
                )
                : (
                  <Button variant="primary"
                    disabled={busy}
                    onClick={() => act("publish")}
                  >
                    Publicar cena
                  </Button>
                )}
            </div>
          </div>
          <Projection roster={roster} scene={preview} />
        </>
      )}
    </div>
  );
}

function ActionCost({ cost }: { cost: number }) {
  const count = normalizeActionCost(cost);
  return <span className="ability-cost" role="img" title={`Custo: ${count} de Adrenalina`} aria-label={`Custo: ${count} de Adrenalina`}>{count ? Array.from({ length: count }, (_, i) => <AdrenalineBolt key={i} />) : "0"}</span>;
}
