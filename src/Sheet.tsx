import { Neural, anatomyCategories as categories } from "./AnatomicalHUD";
import { ModulePalette } from "./ui/ModulePalette";
import { Select } from "./ui/Select";
import { confirmAction } from "./confirmAction";
import { plainRichText } from "./richText";
import { persist, read } from "./local";
import { ordered } from "./SortHandle";
import { attributes, defaults } from "./stats";
import { Ally, baseTraits, hasVehicle, Traits, VehicleStatus, VehicleTypeIcon } from "./Allies";
import { Icon, Picker, Portrait, Upload } from "./Icons";
import { Ammo, colors, experience, Mods, Ranges } from "./Inventory";
import {
  type ComponentPropsWithoutRef,
  Fragment,
  type ReactNode,
  useLayoutEffect,
  useRef,
  useState,
} from "react";
import type { Character } from "./api";
import type { Card, Scalar, Store, Value } from "./useSheets";
import {
  activeConditions,
  Chambers,
  conditions,
  Counter,
  Meter,
  RecentChange,
} from "./Resources";
import { Panel, Pencil } from "./Panel";
import { Button } from "./ui/Button";
import { UiIcon } from "./ui/UiIcon";
import "./sheet.css";
import { RichTextEditor } from "./RichTextEditor";
import { RichTextView } from "./RichTextView";
const sheetTabs = [
  ["Operativo", "activity"],
  ["Equipamentos", "case"],
  ["Cyberware", "chip"],
  ["Aliados", "users"],
] as const;
const vehicleTypes = ["Motocicleta", "Automóvel", "Embarcação", "Aeronave", "Veículo pesado"];
function ConditionIcon({ id, custom }: { id: string; custom?: Scalar }) {
  if (typeof custom === "string" && custom) return <Icon value={custom} />;
  const paths: Record<string, ReactNode> = {
    wounded: <path d="M9 3h6v6h6v6h-6v6H9v-6H3V9h6z"/>,
    nervous: <path d="m13 2-9 12h7l-1 8 10-13h-8z"/>,
    demoralized: <path d="M12 3v17m-7-7 7 7 7-7"/>,
    distracted: <><circle cx="12" cy="12" r="7"/><path d="M12 2v5m0 10v5M2 12h5m10 0h5"/></>,
    afraid: <><path d="m12 3 9 17H3z"/><path d="M12 9v4m0 3h.01"/></>,
    exhausted: <><rect x="3" y="7" width="17" height="10"/><path d="M22 10v4M6 10v4"/></>,
    collapse: <path d="M2 12h5l3-8 4 16 3-8h5"/>,
  };
  return <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">{paths[id] ?? <path d="m12 3 9 9-9 9-9-9z"/>}</svg>;
}
const titles: Record<string, string> = {
  weapon: "Armas",
  contact: "Contatos",
  companion: "Companheiros",
  advantage: "Vantagens",
  experience: "Experiências",
  item: "Itens",
  implant: "Implantes",
  condition: "Outras condições",
};
const initial: Record<string, Card> = {
  companion: { ...baseTraits, maximum: 3, loss: 0 },
  weapon: { reserve: 0, unit: "Pentes" },
  item: { quantity: 1 },
};
// A hidden sheet has zero width. Resize again when returning from a scene,
// or when the available width changes after rotating the phone.
function LongText(props: ComponentPropsWithoutRef<"textarea">) {
  const ref = useRef<HTMLTextAreaElement>(null);
  useLayoutEffect(() => {
    const el = ref.current!;
    let lastWidth = 0;
    function fit() {
      const width = el.offsetWidth;
      if (lastWidth === width) return;
      lastWidth = width;
      if (!width) return;
      el.style.height = el.closest(".ally-editor-fields, .ally-editor-specialty") ? "0px" : "auto";
      el.style.height = el.scrollHeight + 4 + "px";
    }
    fit();
    const observer = new ResizeObserver(fit);
    observer.observe(el);
    return () => observer.disconnect();
  }, [props.value]);
  return <textarea {...props} ref={ref} />;
}
type Kind = "rich" | "longWide" | "text" | "long" | "num" | "check" | string[];
export function Field(
  { label, kind, value, disabled, set, flush }: {
    label: string;
    kind: Kind;
    value: Scalar | undefined;
    disabled: boolean;
    set: (v: Scalar, delay?: number) => void;
    flush: () => void;
  },
) {
  if (kind === "check") {
    return (
      <label className="check">
        <input
          type="checkbox"
          disabled={disabled}
          checked={!!value}
          onChange={(e) => set(e.target.checked)}
        />
        {label}
      </label>
    );
  }
  const text = String(value ?? "");
  const FieldWrapper = kind === "rich" ? "div" : "label";
  return (
    <FieldWrapper className={(kind === "rich" || kind === "long" || kind === "longWide") ? "wide" : ""}>
      {label}
      {Array.isArray(kind)
        ? (
          <Select
            aria-label={label}
            disabled={disabled}
            value={text}
            onChange={(e) => set(e.target.value)}
          >
            {kind[0] !== "Pentes" && <option value="">—</option>}
            {kind.map((s) => <option key={s}>{s}</option>)}
          </Select>
        )
        : kind === "rich"
        ? (
          <RichTextEditor label={label} disabled={disabled} value={text} onChange={v => set(v, 450)} onBlur={flush} />
        )
        : (kind === "long" || kind === "longWide") ? (
          <LongText aria-label={label} rows={3} maxLength={kind === "longWide" ? 42000 : 20000} readOnly={disabled} value={text} onChange={e => set(e.target.value, 450)} onBlur={flush} />
        )
        : kind === "num"
        ? (
          <input
            type="number"
            inputMode="numeric"
            readOnly={disabled}
            min={0}
            max={2147483647}
            value={text}
            onFocus={(e) => e.target.select()}
            onBlur={flush}
            onChange={(e) => {
              const n = Number(e.target.value);
              if (Number.isSafeInteger(n) && n >= 0 && n <= 2147483647) {
                set(
                  n,
                  180,
                );
              }
            }}
          />
        )
        : (
          <input
            maxLength={20000}
            readOnly={disabled}
            value={text}
            onBlur={flush}
            onChange={(e) => set(e.target.value, 450)}
          />
        )}
    </FieldWrapper>
  );
}
export function Sheet(
  { person, editable, store, editor, canClose }: {
    person: Character;
    editable: boolean;
    store: Store;
    editor: ReactNode;
    canClose: () => boolean;
  },
) {
  const position = "mn.view." + store.scope + "." + person.id;
  const [page, tab] = useState(() => {
    const n = read<number>(position, 0);
    return [0, 1, 2, 3].includes(n) ? n : 0;
  });
  const id = person.id, f = store.rows(id);
  const num = (k: string, base = 0) => Number(f[k] ?? defaults[k] ?? base);
  const put = (k: string, v: Value, delay = 0) => {
    if (editable) store.edit(id, k, v, delay);
  };
  const [panel, show] = useState("");
  const [category, filter] = useState(() =>
    read<string>(position + ".filter", "")
  );
  useLayoutEffect(() => {
    persist(position, page);
    persist(position + ".filter", category);
  }, [position, page, category]);

  const str = (key: string) => String(f[key] ?? "");
  const identityColor = /^#[0-9a-f]{6}$/i.test(str("identityColor")) ? str("identityColor") : undefined;
  const sheetAccent = identityColor ?? "#bf9bff";
  const cyber = f.cyberAnnotations == null
    ? [str("cyberNotes"), str("fashion")].filter(Boolean).join("\n\n")
    : str("cyberAnnotations");
  const notes = f.annotations == null
    ? [str("mission"), str("motivation")].filter(Boolean).join("\n\n")
    : str("annotations");
  const change = (key: string) =>
    editable ? (v: number) => put(key, v) : undefined;
  const close = () => {
    if (panel !== "identity" || canClose()) show("");
  };
  function field(
    k: string,
    label: string,
    kind: Kind = "text",
    parent?: string,
  ) {
    const card = parent ? f[parent] as Card : undefined;
    const value = parent
      ? card?.[k] ?? initial[parent.split(":")[0]]?.[k]
      : k === "cyberAnnotations"
      ? cyber
      : k === "annotations"
      ? notes
      : f[k] as Scalar ?? defaults[k];
    return (
      <Field
        key={k}
        label={label}
        kind={kind}
        value={value ?? (kind === "num" ? 0 : undefined)}
        disabled={!editable}
        flush={() => void store.flush(id + "/" + (parent || k))}
        set={(v, d) => {
          if (parent) {
            const current = store.rows(id)[parent] as Card;
            put(parent, { ...current, [k]: v }, d);
          } else put(k, v, d);
        }}
      />
    );
  }
  function ranges(k: string) {
    return (
      <Ranges
        card={f[k] as Card}
        change={editable
          ? (key, v) => put(k, { ...store.rows(id)[k] as Card, [key]: v })
          : undefined}
      />
    );
  }
  function card(k: string) {
    const type = k.split(":")[0],
      c = (a: string, b: string, t: Kind = "text") => field(a, b, t, k);
    const record = f[k] as Card;
    const icon = editable && (
      <Picker
        value={record?.icon}
        set={(v) => put(k, { ...store.rows(id)[k] as Card, icon: v })}
      />
    );
    const identity = (name: string) => {
      const titles: Record<string, string> = { contact: "do aliado", companion: "do companheiro", melee: "da arma branca", weapon: "da arma", item: "do item", condition: "da condição", advantage: "da vantagem", experience: "da experiência", implant: "do implante" };
      const label = "Nome " + (titles[type] ?? (name === "Nome" ? "do registro" : "de " + name.toLocaleLowerCase()));
      return <div className="record-form-identity wide">{icon}<label><input aria-label={label} placeholder={label + "…"} maxLength={20000} readOnly={!editable} value={String(record?.name ?? initial[type]?.name ?? "")} onBlur={() => void store.flush(id + "/" + k)} onChange={e => put(k, { ...store.rows(id)[k] as Card, name: e.target.value }, 450)} /></label></div>;
    };
    switch (type) {
      case "contact":
      case "companion":
        return (
          <>
            {identity("Nome")}
            {editable && <Upload value={String(record?.portrait ?? "")} set={v => put(k, { ...store.rows(id)[k] as Card, portrait: v })} />}
            <h3 className="record-form-section wide">Relações</h3>
            <div className="ally-editor-fields wide">
              {c("bond", "Vínculo", "rich")}
              {c("aid", "Auxílio", "rich")}
              {c("flaw", "Defeito", "rich")}
            </div>
            {type === "companion" && (
              <>
                <h3 className="record-form-section wide">Especialização</h3>
                <div className="ally-editor-specialty wide">{c("specialty", "Especialização", "rich")}</div>
                <h3 className="record-form-section wide">Atributos</h3>
                <div className="ally-editor-stats wide"><Traits
                  data={record ?? baseTraits}
                  set={editable
                    ? (patch) =>
                      put(k, { ...store.rows(id)[k] as Card, ...patch })
                    : undefined}
                />
                {cap(
                  "maximum",
                  "Fôlego total",
                  Number(record?.maximum ?? 3),
                  (v) => put(k, { ...store.rows(id)[k] as Card, maximum: v }),
                  99,
                  Math.max(1, Number(record?.loss ?? 0)),
                )}</div>
              </>
            )}
          </>
        );
      case "melee":
        return (
          <>
            {identity("Arma branca")}
            <h3 className="record-form-section wide">Propriedades</h3>
            {c("effect", "Descrição", "rich")}
            {c("mods", "Modificações", "rich")}
          </>
        );
      case "weapon":
        return (
          <>
            {identity("Arma")}
            <h3 className="record-form-section wide">Desempenho</h3>
            {ranges(k)}
            {c("factory", "Anotações", "rich")}
            {c("mods", "Modificações", "rich")}
            <h3 className="record-form-section wide">Munição</h3>
            {c("reserve", "Reserva", "num")}
            {c("unit", "Unidade", ["Pentes", "Unidades"])}
            {c("loaded", "Pente carregado", "check")}
          </>
        );
      case "item":
        return (
          <>
            {identity("Item")}
            <h3 className="record-form-section wide">Inventário</h3>
            <div className="record-form-inventory wide">
              {c("quantity", "Quantidade", "num")}
              {c("stored", "Guardado", "check")}
            </div>
            {c("effect", "Efeito / Melhorias / Capacidade", "rich")}
          </>
        );
      case "condition":
        return (
          <>
            {identity("Condição")}
            <h3 className="record-form-section wide">Efeito</h3>
            <div className="record-form-condition wide">
              {c("effect", "Penalidade / Efeito")}
              {c("active", "Ativa", "check")}
            </div>
          </>
        );
      case "advantage":
        return (
          <>
            {identity("Vantagem")}
            <h3 className="record-form-section wide">Mecânica</h3>
            {c("effect", "Efeito / Custo / Momento / Frequência", "rich")}
          </>
        );
      case "experience":
        return (
          <>
            {identity("Experiência")}
            <h3 className="record-form-section wide">Classificação</h3>
            {c("type", "Tipo", [
              "Conquista",
              "Cicatriz",
              "Vínculo",
              "Reputação",
            ])}
            {c("effect", "Relato", "rich")}
            {c("used", "Usada neste episódio", "check")}
          </>
        );
      case "implant":
        return (
          <>
            {identity("Implante")}
            <h3 className="record-form-section wide">Especificações</h3>
            {c("category", "Categoria", categories)}
            {c("charge", "Carga resultante", "num")}
            <div className="record-form-flags wide"><label className="check">
              <input
                type="checkbox"
                disabled={!editable}
                checked={record?.variant === "Jailbreak"}
                onChange={(e) =>
                  put(k, {
                    ...record,
                    ...(record.variant === "Update"
                      ? {
                        mods: ["Update", record.mods].filter(Boolean).join(
                          "\n",
                        ),
                      }
                      : {}),
                    variant: e.target.checked ? "Jailbreak" : "Fábrica",
                  })}
              />Jailbreak
            </label>
            {record?.variant === "Update" && (
              <small>Versão anterior · Update</small>
            )}
            {c("damaged", "Avaria", "check")}</div>

            <h3 className="record-form-section wide">Funcionamento</h3>
            {c("effect", "Efeito original / Frequência", "rich")}

            {c("mods", "Melhorias instaladas", "rich")}
          </>
        );
      case "armor":
        return (
          <>
            {identity("Nome")}
            <h3 className="record-form-section wide">Propriedades</h3>
            {c("effect", "Observações", "rich")}
            {c("mods", "Modificações", "rich")}
          </>
        );
      default:
        return (
          <>
            {identity("Modelo")}
            <h3 className="record-form-section wide">Propriedades</h3>

            {c("effect", "Efeito", "rich")}
            {c("mods", "Modificações", "rich")}
          </>
        );
    }
  }
  function backup(local = false) {
    const values: Record<string, Value> = {
      ...defaults,
      instability: 0,
      breath: 0,
      evolution: 0,
      speed: 0,
      charge: 0,
      excess: 0,
      ...store.rows(id, !local),
    };
    attributes.forEach((group, i) =>
      group.forEach((_, j) => {
        values["stat" + i + j] ??= j === 0 ? 2 : 1;
      })
    );
    const file = new Blob([
      JSON.stringify(
        {
          format: "mnemosyne-ficha-v1",
          version: 2,
          createdAt: new Date().toISOString(),
          source: local ? "local" : "confirmed",
          id,
          name: person.name,
          fields: values,
        },
        null,
        2,
      ),
    ], { type: "application/json" });
    const a = document.createElement("a");
    a.download = person.name + (local ? "-local" : "-confirmada") + ".json";
    a.href = URL.createObjectURL(file);
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  }
  if (!store.online) return null;
  const limit = num("limit"),
    shield = (f.shield ?? {}) as Card,
    loss = Number(shield.loss ?? 0);
  const keys = (type: string) =>
    Object.keys(f).filter((k) => k.startsWith(type + ":"));
  const labels: Record<string, string> = {
    weapon: "Arma",
    melee: "Arma branca",
    contact: "Contato",
    companion: "Companheiro",
    advantage: "Vantagem",
    item: "Item",
    implant: "Implante",
    experience: "Experiência",
    condition: "Condição",
    armor: "Armadura",
    deck: "Cyberdeck",
  };
  function add(type: string) {
    if (type === "implant") filter("");
    const k = type + ":" + crypto.randomUUID();
    put(k, type === "condition" ? { active: true } : initial[type] ?? {});
    show(k);
  }
  function order(group: string) {
    return ordered(
      group === "weapon" ? [...keys("weapon"), ...keys("melee")] : keys(group),
      str("order" + group),
    );
  }
  function line(k: string) {
    const type = k.split(":")[0], data = f[k] as Card || {};
    const defaultAccent = type === "experience" ? experience[String(data.type)] || sheetAccent : sheetAccent;
    const storedColor = String(data.color ?? "");
    const accent = /^#[0-9a-f]{6}$/i.test(storedColor) ? storedColor : colors[storedColor] || defaultAccent;
    const setColor = (color: string) => put(k, { ...store.rows(id)[k] as Card, color });
    const name = String(data.name || labels[type]);
    function counter(field: string, label: string, base = 0) {
      return (
        <Counter
          title={label}
          value={Number(data[field] ?? base)}
          change={editable ? (v) => put(k, { ...data, [field]: v }) : undefined}
        />
      );
    }
    return (
      <div
        data-record={k}
        className={"record " + type + (storedColor ? " record-colored" : "")}
        key={k}
        style={{ "--accent": accent } as React.CSSProperties}
      >
        <div className="recordhead">
          <span aria-hidden="true">
            {data.icon ? <Icon value={data.icon} /> : ({
              implant: "⬡",
              experience: "✦",
              weapon: "◎",
              advantage: "◈",
            } as Record<string, string>)[type] || "◇"}
          </span>
          <strong>{name}</strong>
          {data.type && <small>{data.type}</small>}
          {type === "melee" && <small>Arma branca</small>}
          {type === "implant" && (
            <small className="implant-meta">{data.category && <span>{data.category}</span>}<b>Carga {data.charge || 0}</b></small>
          )}
          <div className="record-color-actions">
            {editable && <ModulePalette value={accent} defaultColor={defaultAccent} onChange={setColor} onReset={() => setColor("")} />}
            <Pencil label={(editable ? "Editar " : "Consultar ") + name} edit={() => show(k)} />
          </div>
        </div>
        {[
          data.factory,
          type === "implant" ? "" : data.effect,
          data.variant === "Update" ? "Update" : "",
          type === "weapon" || type === "melee" || type === "implant" ? "" : data.mods,
        ].map((t, i) => !!t && <RichTextView key={i} value={String(t)} />)}

        {type === "melee" && <Mods value={String(data.mods ?? "")} />}
        {(type === "contact" || type === "companion") && (
          <Ally
            data={data}
            companion={type === "companion"}
            change={editable
              ? (v) => put(k, { ...store.rows(id)[k] as Card, loss: v })
              : undefined}
          />
        )}
        {type === "weapon" && (
          <>
            {ranges(k)}
            <Mods value={String(data.mods ?? "")} />
            <div className="flex">
              <Ammo card={data} />
              {counter("reserve", "Reserva")} {data.unit || "Pentes"} em reserva
              {" "}
              {field("loaded", "Carregada", "check", k)}
            </div>
          </>
        )}
        {type === "item" && <div className="item-controls"><span className="item-quantity-label">Quantidade</span>{counter("quantity", "Quantidade", 1)}{type === "item" && <button type="button" className="item-storage" disabled={!editable} aria-pressed={!data.stored} aria-label={data.stored ? "Carregar item" : "Guardar item"} title={data.stored ? "Carregar item" : "Guardar item"} onClick={() => put(k, { ...store.rows(id)[k] as Card, stored: !((store.rows(id)[k] as Card).stored) })}><svg key={data.stored ? "stored" : "carried"} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinejoin="round" strokeLinecap="round" aria-hidden="true">{data.stored ? <><path d="M3 7h18v14H3zM2 3h20v4H2zM9 11h6"/></> : <path d="M8 13V5a1.5 1.5 0 0 1 3 0v5-7a1.5 1.5 0 0 1 3 0v7-5a1.5 1.5 0 0 1 3 0v6-3a1.5 1.5 0 0 1 3 0v7a7 7 0 0 1-7 7h-1c-3 0-4-2-6-5l-3-4a1.7 1.7 0 0 1 2.5-2z"/>}</svg></button>}</div>}
        {type === "implant" && (
          <>
            {(!!data.effect || !!data.mods) && <div className="implant-body">
              {!!data.effect && <RichTextView value={String(data.effect)} />}
              {!!data.mods && <div className="implant-mods"><small>Melhorias</small><RichTextView value={String(data.mods)} /></div>}
            </div>}
            <div className="implant-status">
              {data.variant === "Jailbreak" && <b className="implant-jailbreak">Jailbreak</b>}
              {field("damaged", "Avaria", "check", k)}
            </div>
          </>
        )}
        {type === "experience" &&
          field(
            "used",
            type === "experience" ? "Usada neste episódio" : "Uso marcado",
            "check",
            k,
          )}
      </div>
    );
  }
  function list(type: string) {
    const entries = order(type);
    if (!editable && !entries.length) return null;
    return (
      <section className={"sheetbox " + type + "-group"}>
        <h3 className="sheet-list-heading">
          <span>{titles[type]}</span>
          {editable && (
            <span className="sheet-list-actions">
              {type === "weapon" && (
                <Button aria-label="+ Arma branca" onClick={() => add("melee")}>
                  <UiIcon name="plus" /> Arma branca
                </Button>
              )}
              <Button
                aria-label={"+ " + labels[type]}
                title={"+ " + labels[type]}
                onClick={() => add(type)}
              >
                <UiIcon name="plus" />
                {type === "weapon" ? "Arma de fogo"
                  : type === "contact" ? "Contato"
                  : type === "companion" ? "Companheiro" : null}
              </Button>
            </span>
          )}
        </h3>
        {!entries.length && (type === "contact" || type === "companion") &&
          (
            <p className="ally-empty">
              {type === "contact"
                ? "Pessoas de Night City que podem oferecer ajuda."
                : "Quem acompanha o mercenário de perto."}
            </p>
          )}
        {type === "implant" && !!entries.length && (
          <Select
            aria-label="Filtrar implantes"
            value={category}
            onChange={(e) => filter(e.target.value)}
          >
            <option value="">Todas as categorias</option>
            {categories.map((v) => <option key={v}>{v}</option>)}
          </Select>
        )}
        {type === "implant" && category && !entries.some(k => (f[k] as Card).category === category) && <p className="anatomy-note">Nenhum implante nesta categoria.</p>}
        {type === "item"
          ? [false, true].map((stored) => (
            <div className="itemset" key={String(stored)}>
              <strong>{stored ? "Guardados" : "Carregados"}</strong>
              {entries.filter((k) =>
                !!(f[k] as Card).stored === stored
              ).map(line)}
            </div>
          ))
          : entries.filter((k) =>
            type !== "implant" || !category ||
            (f[k] as Card).category === category
          ).map(line)}
      </section>
    );
  }
  function cap(
    k: string,
    label: string,
    value: number,
    save: (v: number) => void,
    max = 99,
    min = 1,
  ) {
    return (
      <label key={k}>
        {label}
        <input
          type="number"
          inputMode="numeric"
          min={min}
          max={max}
          required
          defaultValue={value}
          onFocus={(e) => e.target.select()}
          onBlur={(e) => {
            const v = e.target.valueAsNumber;
            if (e.target.validity.valid && Number.isInteger(v)) {
              if (
                v !== value
              ) save(v);
            } else e.target.value = String(value);
          }}
          onKeyDown={(e) => {
            if (e.key === "Enter") e.currentTarget.blur();
          }}
        />
      </label>
    );
  }
  const panels: Record<string, [string, ReactNode]> = {
    cash: ["Eurodólares", field("cash", "Saldo · eb", "num")],
    identity: [
      "Identidade",
      <Fragment key="identity">
        {editable && (
          <Upload
            key={id}
            value={str("portrait")}
            set={(v) => put("portrait", v)}
          />
        )}
        {editable && <div className="wide identity-name">{editor}</div>}
        <h3 className="wide identity-section">Perfil</h3>
        {field("age", "Idade", ["Jovem", "Adulto", "Idoso"])}
        {field("archetype", "Arquétipo")}
        {field("profile", "Perfil")}
        {field("job", "Profissão")}
        <h3 className="wide identity-section">Personalidade</h3>
        {field("motto", "Lema", "long")}
        {field("flaw", "Defeito", "long")}
        <h3 className="wide identity-section">História e notas</h3>
        {field("annotations", "Anotações", "rich")}
      </Fragment>,
    ],
    limits: [
      "Limites dos recursos",
      <Fragment key="limits">
        <p className="wide">
          Reduzir o máximo de Fôlego, Adrenalina ou Evoluções reduz também os
          valores acima dele. Instabilidade e Protagonismo podem exceder o
          limite.
        </p>
        {[
          ["breathMax", "Máximo de Fôlego"],
          ["adrenalineMax", "Máximo de Adrenalina"],
          ["heroMax", "Máximo de Protagonismo"],
          ["evolutionMax", "Máximo de Evoluções"],
        ].map(([key, name]) => cap(key, name, num(key), (v) => put(key, v)))}
        {cap(
          "limit",
          "Limite de Instabilidade",
          limit,
          (v) => put("limit", v),
          12,
          0,
        )}
        {field("instability", "Instabilidade atual", "num")}
        {field("hero", "Protagonismo atual", "num")}
      </Fragment>,
    ],
    conditions: [
      "Condições",
      <Fragment key="conditions">
        {conditions.map(([k, t, e]) => (
          <div key={k} className="condition-option wide"><span className="condition-icon"><ConditionIcon id={k} /></span><div className="condition-option-copy">{field(k, t, "check")}<small>{e}</small></div></div>
        ))}
        {keys("condition").map((k) => (
          <div className="condition-option wide" key={k}>
            <span className="condition-icon"><ConditionIcon id={k} custom={(f[k] as Card).icon} /></span><div className="condition-option-copy">{field(
              "active",
              String((f[k] as Card).name || "Condição"),
              "check",
              k,
            )}
            </div><Pencil label="Editar condição" edit={() => show(k)} />
          </div>
        ))}
        <button className="condition-add wide" type="button" onClick={() => add("condition")}>
          <UiIcon name="plus" /> Nova condição personalizada
        </button>
      </Fragment>,
    ],
    vehicle: [
      "Veículo",
      <Fragment key="vehicle">
        <div className="wide">{field("vehicle", "Nome do veículo")}</div>
        <h3 className="record-form-section wide">Especificações</h3>
        <div className="wide vehicle-type-picker" role="group" aria-label="Tipo de veículo">
          {vehicleTypes.map(type => <button type="button" key={type} disabled={!editable} aria-pressed={str("vehicleType") === type} onClick={() => put("vehicleType", type)}><VehicleTypeIcon type={type}/><span>{type}</span></button>)}
          {str("vehicleType") && !vehicleTypes.includes(str("vehicleType")) && <small>Tipo anterior: {str("vehicleType")}</small>}
        </div>
        {cap(
          "speed",
          "Velocidade inicial",
          num("speed") || 1,
          (v) => put("speed", v),
          3,
        )}
        {cap(
          "shield",
          "Blindagem máxima",
          Number(shield.maximum ?? (shield.armored ? 6 : 3)),
          (v) => put("shield", { ...shield, maximum: v }),
          99,
          Math.max(1, loss),
        )}
        <h3 className="record-form-section wide">Descrição</h3>
        {field("vehicleDescription", "Descrição do veículo", "rich")}
        {num("speed") > 3 && (
          <p>
            Velocidade anterior preservada até você escolher um valor de 1 a 3.
          </p>
        )}
      </Fragment>,
    ],
  };
  const type = panel.split(":")[0], active = activeConditions(f);
  const vehicle = hasVehicle(f);
  const latest = (field: string) => store.recent.get(id + "/" + field);
  const res = (k: string, t: string, tint = "", note?: string) => (
    <Meter
      variant={k === "adrenaline" ? "lightning" : k === "hero" ? "sparkle" : "default"}
      title={t}
      value={num(k)}
      max={k === "instability" ? 12 : num(k + "Max")}
      limit={k === "instability" ? limit : undefined}
      setLimit={k === "instability" ? change("limit") : undefined}
      change={change(k)}
      recent={latest(k)}
      note={k === "breath" && num(k) >= num("breathMax")
        ? "Último Gás"
        : k === "breath" && num(k) >= 8
        ? "No Limite"
        : k === "instability" && num(k) === limit
        ? "No limite neural"
        : note}
      tint={tint + " " + k}
      unbounded={k === "hero" || k === "instability"}
    >
      {k === "instability" && <div className="neural-options">{field("egoUsed", "EGO neste episódio", "check")}{field("rupture", "Ruptura", "check")}</div>}
    </Meter>
  );
  return (
    <div className={f.collapse ? "sheet in-collapse" : "sheet"} style={{ "--sheet-accent": sheetAccent } as React.CSSProperties}>
      <section className="dashboard">
        <div className="identity">
          <div className="biotop">
            <div className="identity-nameblock">
              <small>{str("archetype") || "Mercenário"}</small>
              <h2>{person.name}</h2>
            </div>
            <Portrait
              value={f.portrait}
              fallback={Array.from(person.name)[0]}
            />
            {(str("profile") || str("age") || str("job")) && (
              <div className="identity-profile">
                {str("profile") && <div>{str("profile")}</div>}
                {str("age") && <div className="identity-age">{str("age")}</div>}
                {str("job") && <div className="identity-job"><small>Profissão</small><div>{str("job")}</div></div>}
              </div>
            )}
          </div>
          {[["motto", "Lema"], ["flaw", "Defeito"]].map((
            [k, t],
          ) =>
            str(k) && (
              <div key={k} className={k}>
                <small>{t}</small>
                <p>{str(k)}</p>
              </div>
            )
          )}
          {notes && (
            <div className="annotations">
              <small>Anotações</small>
              <RichTextView value={notes} />
            </div>
          )}
          {res("evolution", "Evoluções", "mint")}
          <div className="identity-actions">
            <Pencil
              label={editable ? "Editar identidade" : "Consultar identidade"}
              edit={() => show("identity")}
            />
            {editable && <ModulePalette value={identityColor} defaultColor="#bf9bff" onChange={color => put("identityColor", color)} onReset={() => put("identityColor", "")} label="Alterar cor da identidade" />}
            {editable && (
              <Button
                variant="ghost"
                className="limits"
                onClick={() => show("limits")}
              >
                <UiIcon name="settings" /> Limites dos recursos
              </Button>
            )}
            {!editable && <small>Somente leitura</small>}
          </div>
        </div>
        <div className="resources">
          {res("breath", "Fôlego perdido", "red")}
          {res(
            "instability",
            "Instabilidade",
            "",
            num("instability") > limit
              ? "Excedente +" + (num("instability") - limit)
              : (12 - limit) + " riscados · Limite neural",
          )}
          {res("adrenaline", "Adrenalina", "yellow")}
          {res("hero", "Protagonismo")}
      <section className="ailments resource-conditions">
        <div className="condition-heading"><h3>Condições</h3>{editable && <button className="condition-add" type="button" onClick={() => show("conditions")}><UiIcon name="plus" /> Adicionar</button>}</div>
        <div className="condition-list">
        {active.map(([k, t, e]) => (
          <button
            type="button"
            key={k}
            disabled={!editable}
            title={"Remover " + t}
            className={"condition " + (k.includes(":") ? "custom" : k)}
            onClick={() =>
              put(
                k,
                k.includes(":") ? { ...f[k] as Card, active: false } : false,
              )}
          >
            <span className="condition-icon"><ConditionIcon id={k} custom={(f[k] as Card)?.icon} /></span><span className="condition-copy"><b>{t}</b>{e && <small>{plainRichText(e)}</small>}</span>{editable && <span className="condition-remove" aria-hidden="true">×</span>}
          </button>
        ))}
        {!active.length && <small>Nenhuma ativa</small>}
        </div>
      </section>
          <Chambers
            recent={latest("bullets")}
            value={num("bullets")}
            change={change("bullets")}
          />
        </div>
      </section>
      <nav aria-label="Seções da ficha">
        {sheetTabs.map(([title, icon], i) => (
          <button
            type="button"
            key={title}
            aria-pressed={page === i}
            onClick={() => tab(i)}
          >
            <UiIcon name={icon} />{title}
          </button>
        ))}
      </nav>
      {page === 0 && (
        <div className="columns sheet-page-enter">
          <section className="sheetbox">
            <h3>Atributos e perícias</h3>
            <div className="stats">
              {attributes.map((group, i) => (
                <section
                  key={i}
                  className={f[conditions[i][0]] ? "affected" : ""}
                >
                  {group.map((name, j) => {
                    const k = "stat" + i + j;
                    return (
                      <Meter
                        key={k}
                        title={name}
                        note={j === 0 && f[conditions[i][0]] ? conditions[i][1] + " · −1" : undefined}
                        value={num(k, j === 0 ? 2 : 1)}
                        max={3}
                        compact
                        change={change(k)}
                      />
                    );
                  })}
                </section>
              ))}
            </div>
          </section>
          <div>{list("advantage")}{list("experience")}</div>
        </div>
      )}
      {page === 1 && (
        <div className="columns inventory sheet-page-enter">
          <div>
            {list("weapon")}
            <section className="sheetbox inventory-armor">
              <h3>Proteção</h3>
              {Object.keys(f.armor ?? {}).length
                ? line("armor")
                : editable && (
                  <button
                    type="button"
                    className="optional"
                    onClick={() => show("armor")}
                  >
                    + Adicionar proteção
                  </button>
                )}
            </section>
          <section className="sheetbox inventory-deck">
            <h3>Cyberdeck</h3>
            {f.deck && Object.keys(f.deck as Card).length > 0 && !f.deckHidden
              ? line("deck")
              : editable && (
                <button
                  className="optional"
                  type="button"
                  onClick={() => {
                    if (f.deckHidden) put("deckHidden", false);
                    show("deck");
                  }}
                >
                  + Adicionar cyberdeck
                </button>
              )}
          </section>
          </div>
          <div>
            <section className="sheetbox inventory-cash">
              <h3>
                Eurodólares {editable && (
                  <Pencil
                    label="Editar saldo"
                    edit={() => show("cash")}
                  />
                )}
              </h3>
              <strong className="cash">
                {num("cash").toLocaleString("pt-BR")} eb
              </strong>
            </section>
            <section className="sheetbox teal ego-inventory">
              <div className="ego-heading"><b>EGO</b><RecentChange title="EGO" recent={latest("ego")} /><Counter title="EGO" value={num("ego")} change={change("ego")} /></div>
              <small>{num("ego") ? "Doses disponíveis" : "Sem doses"}</small>
            </section>
            {list("item")}
          <div className="inventory-vehicle">
            {vehicle
              ? (
                <section className={"sheetbox" + (str("vehicleColor") ? " vehicle-colored" : "")} style={{ "--accent": /^#[0-9a-f]{6}$/i.test(str("vehicleColor")) ? str("vehicleColor") : sheetAccent } as React.CSSProperties}>
                  <h3>
                    {str("vehicleType") && <span className="vehicle-type-icon"><VehicleTypeIcon type={str("vehicleType")}/></span>}
                    <span className="vehicle-name">{str("vehicle") || "Veículo"}</span>
                    <div className="record-color-actions">
                    {editable && <ModulePalette value={str("vehicleColor")} defaultColor={sheetAccent} onChange={color => put("vehicleColor", color)} onReset={() => put("vehicleColor", "")} />}
                    {editable && (
                      <Pencil
                        label="Editar veículo"
                        edit={() => show("vehicle")}
                      />
                    )}
                    </div>
                  </h3>
                  {str("vehicleType") && <p>{str("vehicleType")}</p>}
                  <div className="vehicle-dashboard">
                    <div className="vehicle-initial"><b>Vel. inicial</b><div className="vehicle-gauge"><svg viewBox="0 0 80 72" aria-hidden="true"><path d="M13 61 A34 34 0 1 1 67 61" fill="none" stroke="currentColor" strokeWidth="3" strokeDasharray="4 3"/></svg><strong>{num("speed") || 1}</strong></div><Counter title="Velocidade inicial" value={num("speed") || 1} min={1} max={3} change={change("speed")}/></div>
                    <VehicleStatus data={f} recent={latest} change={editable ? put : undefined}/>
                  </div>
                  {str("vehicleDescription") && <div className="vehicle-description"><h4>Descrição</h4><RichTextView value={str("vehicleDescription")}/></div>}
                </section>
              )
              : editable && (
                <section className="sheetbox">
                  <h3>Veículos</h3>
                  <button
                    className="optional"
                    type="button"
                    onClick={() => {
                      if (f.vehicleHidden) put("vehicleHidden", false);
                      else put("speed", 1);
                      show("vehicle");
                    }}
                  >
                    + Adicionar veículo
                  </button>
                </section>
              )}
          </div>
          </div>
        </div>
      )}
      {page === 2 && (
        <div className="columns inventory sheet-page-enter">
          <Neural
            implants={order("implant").map(key => ({ key, data: f[key] as Card }))}
            category={category}
            filter={filter}
            selectedImplant={panel}
            openImplant={show}
          />
          <div>
            {list("implant")}
            <section className="sheetbox">
              {field("cyberAnnotations", "Anotações", "longWide")}
            </section>
          </div>
        </div>
      )}
      {page === 3 && (
        <div className="columns allies sheet-page-enter">
          {list("contact")}
          {list("companion")}
        </div>
      )}
      <div className="row">
        <Button variant="ghost" className="backup" onClick={() => backup()}>
          <UiIcon name="download" /> Exportar ficha
        </Button>
        <small>Última versão confirmada</small>
        {[...store.edits.values()].some((d) => d.row.character_id === id) && (
          <button type="button" onClick={() => backup(true)}>
            Exportar versão local com pendências
          </button>
        )}
      </div>
      {panel && (
        <Panel title={panels[panel]?.[0] ?? labels[type]} close={close} className={"sheet-drawer" + (panel === "identity" ? " identity-drawer" : "")}>
          <div className={"formgrid" + ((panel.includes(":") || ["armor","deck","vehicle"].includes(panel)) ? " record-form" : "")}>
            {panels[panel]?.[1] ?? card(panel)}
          </div>
          {store.edits.size > 0 && (
            <small role="status">
              {[...store.edits.values()].find((d) => d.error)?.error
                ? "Edição pendente. Feche o painel para revisar."
                : "Salvando…"}
            </small>
          )}
          <div className="panelactions">
            {editable &&
              ((panel === "deck" && !!f.deck) ||
                (panel === "armor" && !!Object.keys(f.armor ?? {}).length) ||
                panel === "vehicle") &&
              (
                <button
                  type="button"
                  className="remove"
                  onClick={async () => {
                    if (!await confirmAction(
                        "Remover " +
                          (panel === "deck"
                            ? "o cyberdeck"
                            : panel === "armor"
                            ? "a proteção"
                            : "o veículo") +
                          " e seus dados?",
                      )
                    ) return;
                    if (panel === "deck" || panel === "armor") put(panel, {});
                    else {
                      for (
                        const k of [
                          "vehicle",
                          "vehicleColor",
                          "vehicleType",
                          "vehicleDescription",
                        ]
                      ) if (f[k]) put(k, "");
                      put("speed", 0);
                      if (f.vehicleSpeed != null) put("vehicleSpeed", "");
                      if (f.shield) put("shield", {});
                    }
                    show("");
                  }}
                >
                  Remover
                </button>
              )} {editable && panel.includes(":") && (
              <button
                type="button"
                className="remove"
                onClick={async () => {
                  if (await confirmAction("Remover esta entrada da ficha?")) {
                    put(panel, null);
                    show("");
                  }
                }}
              >
                Remover
              </button>
            )}
            <Button variant="primary" className="done" onClick={close}>
              Concluir
            </Button>
          </div>
        </Panel>
      )}
    </div>
  );
}
