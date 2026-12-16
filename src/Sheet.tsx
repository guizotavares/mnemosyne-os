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
  capacities,
  Chambers,
  conditions,
  Counter,
  Meter,
} from "./Resources";
import { Panel, Pencil } from "./Panel";
import "./sheet.css";
const attributes = [
  ["Físico", "Resistência", "Luta", "Força", "Acrobacia"],
  ["Reflexos", "Sangue-frio", "Pilotagem", "Pontaria", "Sobrevivência"],
  ["Presença", "Sedução", "Liderança", "Lábia", "Estilo"],
  ["Foco", "Investigação", "Tecnologia", "Cuidados", "Conhecimento"],
  ["Instinto", "Percepção", "Destreza", "Furtividade", "Manha de Rua"],
];
const defaults: Record<string, number> = {
  ...capacities,
  hero: 1,
  adrenaline: 1,
  bullets: 1,
  ego: 1,
  limit: 12,
  cash: 200,
};
const categories = [
  "Cérebro",
  "Sistema Nervoso",
  "Olhos",
  "Coração",
  "Braços",
  "Mãos",
  "Pernas",
  "Corpo",
  "Esqueleto",
  "Pele",
];
const titles: Record<string, string> = {
  weapon: "Armas e munição",
  advantage: "Vantagens",
  experience: "Experiências",
  item: "Itens carregados",
  implant: "Implantes",
  condition: "Outras condições",
};
const initial: Record<string, Card> = {
  weapon: { reserve: 0, unit: "Pentes" },
  item: { quantity: 1 },
};
export function SaveState({ store }: { store: Store }) {
  return (
    <div className="sheetstate" role="status">
      {store.cacheFailed && (
        <p role="alert">
          O navegador não pôde guardar a fila local. Aguarde a confirmação antes
          de sair.
        </p>
      )}
      {store.failed
        ? (
          <button type="button" onClick={store.refresh}>
            Falha ao sincronizar fichas · Tentar de novo
          </button>
        )
        : !store.online
        ? "Abrindo fichas…"
        : store.edits.size &&
            !Array.from(store.edits.values()).some((d) => d.error)
        ? "Salvando…"
        : ""}
      {[...store.edits].map(([k, d]) =>
        d.error && (
          <div key={k} role="alert">
            <b>
              {d.error === "Pendente"
                ? "Pendente · reenvio ao reconectar"
                : d.error}
            </b>{" "}
            · Sua edição <pre>{JSON.stringify(d.row.value)}</pre>
            {d.error === "Conflito" && (
              <>
                Na mesa <pre>{JSON.stringify(store.saved.get(k)?.value)}</pre>
              </>
            )}
            <button type="button" onClick={() => store.decide(k, true)}>
              {d.error === "Conflito" ? "Usar minha edição" : "Tentar de novo"}
            </button>
            <button type="button" onClick={() => store.decide(k, false)}>
              Usar valor da mesa
            </button>
          </div>
        )
      )}
    </div>
  );
}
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
      el.style.height = "auto";
      el.style.height = el.scrollHeight + 4 + "px";
    }
    fit();
    const observer = new ResizeObserver(fit);
    observer.observe(el);
    return () => observer.disconnect();
  }, [props.value]);
  return <textarea {...props} ref={ref} />;
}
type Kind = "text" | "long" | "num" | "check" | string[];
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
  return (
    <label className={kind === "long" ? "wide" : ""}>
      {label}
      {Array.isArray(kind)
        ? (
          <select
            aria-label={label}
            disabled={disabled}
            value={text}
            onChange={(e) => set(e.target.value)}
          >
            {kind[0] !== "Pentes" && <option value="">—</option>}
            {kind.map((s) => <option key={s}>{s}</option>)}
          </select>
        )
        : kind === "long"
        ? (
          <LongText
            aria-label={label}
            rows={3}
            maxLength={label === "Anotações" ? 42000 : 20000}
            readOnly={disabled}
            value={text}
            onChange={(e) => set(e.target.value, 450)}
            onBlur={flush}
          />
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
    </label>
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
  const [page, tab] = useState(0);
  const id = person.id, f = store.rows(id);
  const num = (k: string, base = 0) => Number(f[k] ?? defaults[k] ?? base);
  const put = (k: string, v: Value, delay = 0) => {
    if (editable) store.edit(id, k, v, delay);
  };
  const [panel, show] = useState("");
  const [category, filter] = useState("");
  const str = (key: string) => String(f[key] ?? "");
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
  function card(k: string) {
    const type = k.split(":")[0],
      c = (a: string, b: string, t: Kind = "text") => field(a, b, t, k);
    const record = f[k] as Card;
    const icon = c("icon", "Ícone", [
      "◈",
      "✦",
      "⬡",
      "☠",
      "⚡",
      "◎",
      "✚",
      "▣",
      "△",
      "◆",
      "◇",
    ]);
    switch (type) {
      case "weapon":
        return (
          <>
            {c("name", "Arma")}
            {icon}
            {c("capacity", "Melhorias · ocupadas / limite")}
            <div className="ranges wide">
              {["CC", "C", "M", "L"].map((x) => {
                const key = x.toLowerCase(),
                  options = ["-3", "-2", "-1", "0", "+1", "+2", "+3", "A", "X"],
                  legacy = String(record?.[key] ?? "");
                if (legacy && !options.includes(legacy)) options.push(legacy);
                return c(key, x, options);
              })}
            </div>
            {c("factory", "Fábrica", "long")}
            {c("mods", "Modificações / Gambiarra", "long")}
            {c("reserve", "Reserva", "num")}
            {c("unit", "Unidade", ["Pentes", "Unidades"])}
            {c("loaded", "Pente carregado", "check")}
          </>
        );
      case "item":
        return (
          <>
            {c("name", "Item")}
            {icon}
            {c("quantity", "Quantidade", "num")}
            {c("effect", "Efeito / Melhorias / Capacidade", "long")}
          </>
        );
      case "condition":
        return (
          <>
            {c("name", "Condição")}
            {c("effect", "Penalidade / Efeito")}
            {c("active", "Ativa", "check")}
          </>
        );
      case "advantage":
        return (
          <>
            {c("name", "Vantagem")}
            {icon}
            {c("used", "Usada", "check")}
            {c("effect", "Efeito / Custo / Momento / Frequência", "long")}
          </>
        );
      case "experience":
        return (
          <>
            {c("name", "Experiência")}
            {c("type", "Tipo", [
              "Conquista",
              "Cicatriz",
              "Vínculo",
              "Reputação",
            ])}
            {c("effect", "Relato", "long")}
            {c("used", "Usada neste episódio", "check")}
          </>
        );
      case "implant":
        return (
          <>
            {c("category", "Categoria", categories)}
            {c("name", "Implante")}
            {icon}
            {c("charge", "Carga resultante", "num")}
            <label className="check">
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
            {c("damaged", "Avaria", "check")}
            {c("used", "Usado", "check")}
            {c("effect", "Efeito original / Frequência", "long")}
            {c("capacity", "Capacidade")}
            {c("upgradeUsed", "Melhorias usadas", "check")}
            {c("mods", "Melhorias instaladas", "long")}
          </>
        );
      default:
        return (
          <>
            {c("name", "Modelo")}
            {c("capacity", "Capacidade · ocupada / limite")}
            {c("effect", "Efeito", "long")}
            {c("mods", "Modificações", "long")}
            {c("frequency", "Uso / Frequência das melhorias")}
            {c("upgradeUsed", "Melhorias usadas", "check")}
            {c("used", "Equipamento usado", "check")}
          </>
        );
    }
  }
  function backup() {
    const values: Record<string, Value> = {
      ...defaults,
      instability: 0,
      breath: 0,
      evolution: 0,
      speed: 0,
      charge: 0,
      excess: 0,
      ...f,
    };
    attributes.forEach((group, i) =>
      group.forEach((_, j) => {
        values["stat" + i + j] ??= j === 0 ? 2 : 1;
      })
    );
    const file = new Blob([
      JSON.stringify(
        { format: "mnemosyne-ficha-v1", id, name: person.name, fields: values },
        null,
        2,
      ),
    ], { type: "application/json" });
    const a = document.createElement("a");
    a.download = person.name + ".json";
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
    advantage: "Vantagem",
    item: "Item",
    implant: "Implante",
    experience: "Experiência",
    condition: "Condição",
    armor: "Armadura",
    deck: "Cyberdeck",
  };
  function add(type: string) {
    const k = type + ":" + crypto.randomUUID();
    put(k, type === "condition" ? { active: true } : initial[type] ?? {});
    show(k);
  }
  function line(k: string) {
    const type = k.split(":")[0], data = f[k] as Card || {};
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
      <div className="record" key={k}>
        <div className="recordhead">
          <span aria-hidden="true">
            {data.icon ||
              ({
                implant: "⬡",
                experience: "✦",
                weapon: "◎",
                advantage: "◈",
              } as Record<string, string>)[type] || "◇"}
          </span>
          <strong>{name}</strong>
          {data.type && <small>{data.type}</small>}
          {type === "item" && counter("quantity", "Quantidade", 1)}
          {type === "implant" && (
            <small>{data.category} · Carga {data.charge || 0}</small>
          )}
          <Pencil
            label={(editable ? "Editar " : "Consultar ") + name}
            edit={() => show(k)}
          />
        </div>
        {type === "weapon" && (
          <div className="ranges">
            {["CC", "C", "M", "L"].map((range) => (
              <div key={range}>
                {range} <b>{data[range.toLowerCase()] || "—"}</b>
              </div>
            ))}
          </div>
        )}
        {[
          data.factory,
          data.effect,
          data.variant === "Update" ? "Update" : "",
          data.mods,
          data.frequency,
        ].map((t, i) => !!t && <p key={i}>{t}</p>)}
        {data.capacity && <small>Capacidade · {data.capacity}</small>}
        {type === "weapon" && (
          <div className="flex">
            {field("loaded", "Carregada", "check", k)}
            <span className="clips" aria-hidden="true">
              {"▮".repeat(Math.min(8, Number(data.reserve ?? 0)))}
            </span>
            {data.unit || "Pentes"} {counter("reserve", "Reserva")}
          </div>
        )}
        {type === "implant" && (
          <div className="flex">
            {data.variant === "Jailbreak" && <b>Jailbreak</b>}
            {field("damaged", "Avaria", "check", k)}
          </div>
        )}
        {(type === "experience" || data.used !== undefined) &&
          field(
            "used",
            type === "experience" ? "Usada neste episódio" : "Uso marcado",
            "check",
            k,
          )}
        {data.upgradeUsed && <small>Melhorias usadas</small>}
      </div>
    );
  }
  function list(type: string) {
    const entries = keys(type);
    if (!editable && !entries.length) return null;
    return (
      <section className="sheetbox">
        <h3>
          {titles[type]}
          {editable && (
            <button
              type="button"
              aria-label={"+ " + labels[type]}
              onClick={() => add(type)}
            >
              +
            </button>
          )}
        </h3>
        {type === "implant" && !!entries.length && (
          <select
            aria-label="Filtrar implantes"
            value={category}
            onChange={(e) => filter(e.target.value)}
          >
            <option value="">Todas as categorias</option>
            {categories.map((v) => <option key={v}>{v}</option>)}
          </select>
        )}
        {entries.filter((k) =>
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
    identity: [
      "Identidade",
      <Fragment key="identity">
        {editable && <div className="wide">{editor}</div>}
        {field("age", "Idade", ["Jovem", "Adulto", "Idoso"])}
        {field("archetype", "Arquétipo")}
        {field("profile", "Perfil")}
        {field("job", "Profissão")}
        {field("motto", "Lema", "long")}
        {field("flaw", "Defeito", "long")}
        {field("annotations", "Anotações", "long")}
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
          <div key={k}>
            {field(k, t, "check")}
            <small>{e}</small>
          </div>
        ))}
        {keys("condition").map((k) => (
          <div className="flex" key={k}>
            {field(
              "active",
              String((f[k] as Card).name || "Condição"),
              "check",
              k,
            )}
            <Pencil label="Editar condição" edit={() => show(k)} />
          </div>
        ))}
        <button type="button" onClick={() => add("condition")}>
          + Personalizada
        </button>
      </Fragment>,
    ],
    vehicle: [
      "Veículo",
      <Fragment key="vehicle">
        {field("vehicle", "Nome do veículo")}
        {field("vehicleType", "Tipo(s)")}
        {field("vehicleMods", "Modificações", "long")}
        {field("vehicleCapacity", "Capacidade")}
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
        {num("speed") > 3 && (
          <p>
            Velocidade anterior preservada até você escolher um valor de 1 a 3.
          </p>
        )}
      </Fragment>,
    ],
  };
  const type = panel.split(":")[0], active = activeConditions(f);
  const vehicle = [
    "vehicle",
    "vehicleType",
    "vehicleCapacity",
    "vehicleMods",
    "speed",
    "shield",
  ].some((k) => !!f[k]);
  const res = (k: string, t: string, tint = "", note?: string) => (
    <Meter
      title={t}
      value={num(k)}
      max={k === "instability" ? 12 : num(k + "Max")}
      limit={k === "instability" ? limit : undefined}
      setLimit={k === "instability" ? change("limit") : undefined}
      change={change(k)}
      note={note}
      tint={tint + " " + k}
      unbounded={k === "hero" || k === "instability"}
    />
  );
  return (
    <div className={f.collapse ? "sheet in-collapse" : "sheet"}>
      <section className="dashboard">
        <div className="identity">
          <div className="biotop">
            <span className="seal">{Array.from(person.name)[0]}</span>
            <div>
              <small>{str("archetype") || "Mercenário"}</small>
              <h2>{person.name}</h2>
              {str("profile")}
            </div>
          </div>
          {[["job", "Profissão"], ["motto", "Lema"], ["flaw", "Defeito"]].map((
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
              <p>{notes}</p>
            </div>
          )}
          {res("evolution", "Evoluções", "mint")}
          <div className="flex">
            {str("age") && <span className="age">{str("age")}</span>}
            <Pencil
              label={editable ? "Editar identidade" : "Consultar identidade"}
              edit={() => show("identity")}
            />
            {!editable && <small>Somente leitura</small>}
          </div>
        </div>
        <div className="resources">
          {editable && (
            <button
              type="button"
              aria-label="Limites dos recursos"
              className="limits"
              onClick={() => show("limits")}
            >
              ☷　Limites dos recursos
            </button>
          )}
          {res("breath", "Fôlego perdido", "red")}
          {res("adrenaline", "Adrenalina", "yellow")}
          {res(
            "instability",
            "Instabilidade",
            "",
            num("instability") > limit
              ? "Excedente +" + (num("instability") - limit)
              : (12 - limit) + " riscados · Limite neural",
          )}
          {res("hero", "Protagonismo")}
          <Chambers value={num("bullets")} change={change("bullets")} />
          <div className="ego flex">
            EGO{" "}
            <Counter title="EGO" value={num("ego")} change={change("ego")} />
            {field("egoUsed", "EGO neste episódio", "check")}
            {field("rupture", "Ruptura", "check")}
          </div>
        </div>
      </section>
      <section className="ailments flex">
        <h3>Condições</h3>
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
            <span className="signal" aria-hidden="true">
              {({
                wounded: "✚",
                nervous: "ϟ",
                demoralized: "↓",
                distracted: "◎",
                afraid: "◇",
                exhausted: "◒",
                collapse: "⚠",
              } as Record<string, string>)[k] ?? "◆"}
            </span>{" "}
            <b>{t}</b> {e} {editable && " ×"}
          </button>
        ))}
        {!active.length && <small>Nenhuma ativa</small>}
        {editable && (
          <button type="button" onClick={() => show("conditions")}>
            + Condição
          </button>
        )}
      </section>
      <nav aria-label="Seções da ficha">
        {["Operativo", "Equipamentos", "Cyberware"].map((t, i) => (
          <button
            type="button"
            key={i}
            aria-pressed={page === i}
            onClick={() => tab(i)}
          >
            {t}
          </button>
        ))}
      </nav>
      {page === 0 && (
        <div className="columns">
          <section className="sheetbox">
            <h3>Atributos e perícias</h3>
            <div className="stats">
              {attributes.map((group, i) => (
                <section
                  key={i}
                  className={f[conditions[i][0]] ? "affected" : ""}
                >
                  {!!f[conditions[i][0]] && (
                    <small>{conditions[i][1]} · −1</small>
                  )}
                  {group.map((name, j) => {
                    const k = "stat" + i + j;
                    return (
                      <Meter
                        key={k}
                        title={name}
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
        <div className="columns">
          <div>
            {list("weapon")}
            <section className="sheetbox">
              <h3>Proteção e interface</h3>
              {line("armor")}
              {line("deck")}
            </section>
          </div>
          <div>
            <section className="sheetbox">
              <h3>Eurodólares</h3>
              {field("cash", "Saldo · eb", "num")}
            </section>
            {list("item")}
            <details className="sheetbox">
              <summary>Reserva e notas</summary>
              {field("equipment", "Equipamentos / Ferramentas", "long")}
              {field("storage", "Reserva / Local e itens", "long")}
              {field("extraAmmo", "Munição extra", "long")}
            </details>
            {vehicle
              ? (
                <section className="sheetbox">
                  <h3>
                    {str("vehicle") || "Veículo"}
                    {editable && (
                      <Pencil
                        label="Editar veículo"
                        edit={() => show("vehicle")}
                      />
                    )}
                  </h3>
                  <p>
                    {[
                      str("vehicleType"),
                      str("vehicleCapacity"),
                      str("vehicleMods"),
                    ].filter(Boolean).join(" · ")}
                  </p>
                  <Meter
                    title="Velocidade inicial"
                    value={num("speed")}
                    max={3}
                    min={1}
                    change={change("speed")}
                  />
                  <Meter
                    title="Blindagem perdida"
                    value={loss}
                    max={Number(shield.maximum ?? (shield.armored ? 6 : 3))}
                    tint="red"
                    change={editable
                      ? (v) => put("shield", { ...shield, loss: v })
                      : undefined}
                  />
                </section>
              )
              : editable && (
                <button
                  type="button"
                  onClick={() => {
                    put("speed", 1);
                    show("vehicle");
                  }}
                >
                  + Veículo
                </button>
              )}
          </div>
        </div>
      )}
      {page === 2 && (
        <div className="columns">
          {list("implant")}
          <div>
            <section className="sheetbox">
              <h3>Interface somática</h3>
              <p>Neural Link Mnemosyne · Carga 0</p>
              <div className="formgrid">
                {field("charge", "Carga instalada · 4 segura", "num")}
                {field("excess", "Excesso de carga", "num")}
              </div>
            </section>
            <details className="sheetbox">
              <summary>Observações</summary>
              {field("cyberNotes", "Observações de cyberware", "long")}
              {field(
                "fashion",
                "Fashionware / Observações · Próteses restaurativas de Carga 0",
                "long",
              )}
            </details>
          </div>
        </div>
      )}
      <button type="button" className="backup" onClick={backup}>
        Exportar ficha
      </button>
      {panel && (
        <Panel title={panels[panel]?.[0] ?? labels[type]} close={close}>
          <div className="formgrid">
            {panels[panel]?.[1] ?? card(panel)}
            {editable && panel.includes(":") && (
              <button
                type="button"
                className="remove"
                onClick={() => {
                  if (confirm("Remover esta entrada da ficha?")) {
                    put(panel, null);
                    show("");
                  }
                }}
              >
                Remover
              </button>
            )}
          </div>
          {store.edits.size > 0 && (
            <small role="status">
              {[...store.edits.values()].find((d) => d.error)?.error
                ? "Edição pendente. Feche o painel para revisar."
                : "Salvando…"}
            </small>
          )}
          <button type="button" className="accent done" onClick={close}>
            Concluir
          </button>
        </Panel>
      )}
    </div>
  );
}
