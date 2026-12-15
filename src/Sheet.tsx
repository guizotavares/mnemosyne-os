import {
  type ComponentPropsWithoutRef,
  type ReactNode,
  useLayoutEffect,
  useRef,
  useState,
} from "react";
import type { Character } from "./api";
import type { Card, Scalar, Store, Value } from "./useSheets";
import "./sheet.css";
const attributes = [
  ["Físico", "Resistência", "Luta", "Força", "Acrobacia"],
  ["Reflexos", "Sangue-frio", "Pilotagem", "Pontaria", "Sobrevivência"],
  ["Presença", "Sedução", "Liderança", "Lábia", "Estilo"],
  ["Foco", "Investigação", "Tecnologia", "Cuidados", "Conhecimento"],
  ["Instinto", "Percepção", "Destreza", "Furtividade", "Manha de Rua"],
];
const defaults: Record<string, number> = {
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
export function Meter({
  title,
  value,
  max,
  change,
  tint = "",
  note,
  limit = max,
  compact = false,
}: {
  title: string;
  value: number;
  max: number;
  change?: (v: number) => void;
  tint?: string;
  note?: string;
  limit?: number;
  compact?: boolean;
}) {
  return (
    <div className={"meter " + tint + (compact ? " compact" : "")}>
      <div>
        <b>{title}</b>
        <output>
          {value} <span>/ {limit}</span>
        </output>
      </div>
      <div role="group" aria-label={title} className="track">
        {Array.from(
          { length: max + 1 },
          (_, n) => (
            <button
              type="button"
              disabled={!change}
              className={(n && n <= value ? "lit " : "") +
                (n > limit ? "cut " : "") +
                (title === "Fôlego perdido" && n === 8 ? "boundary" : "")}
              key={n}
              aria-pressed={n === value}
              aria-label={title + " " + n}
              onClick={() => change?.(n)}
            >
              {n === 0 ? "0" : n > limit ? "×" : n === value ? "✓" : ""}
            </button>
          ),
        )}
      </div>
      {note && <small>{note}</small>}
    </div>
  );
}
export function SaveState({ store }: { store: Store }) {
  return (
    <div className="sheetstate" role="status">
      {store.cacheFailed&&<p role="alert">O navegador não pôde guardar a fila local. Aguarde a confirmação antes de sair.</p>}{store.failed
        ? (
          <button onClick={store.refresh}>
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
            <b>{d.error==="Pendente"?"Pendente · reenvio ao reconectar":d.error}</b> · Sua edição{" "}
            <pre>{JSON.stringify(d.row.value)}</pre>
            {d.error === "Conflito" && (
              <>
                Na mesa <pre>{JSON.stringify(store.saved.get(k)?.value)}</pre>
              </>
            )}
            <button onClick={() => store.decide(k, true)}>
              {d.error === "Conflito" ? "Usar minha edição" : "Tentar de novo"}
            </button>
            <button onClick={() => store.decide(k, false)}>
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
            maxLength={20000}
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
  { person, editable, store, editor }: {
    person: Character;
    editable: boolean;
    store: Store;
    editor: ReactNode;
  },
) {
  const [page, tab] = useState(0);
  const id = person.id, f = store.rows(id);
  const num = (k: string, base = 0) => Number(f[k] ?? defaults[k] ?? base);
  const put = (k: string, v: Value, delay = 0) => {
    if (editable) store.edit(id, k, v, delay);
  };
  const meter = (
    k: string,
    t: string,
    max: number,
    tint = "",
    note?: string,
    limit = max,
    compact = false,
    base = 0,
  ) => (
    <Meter
      title={t}
      value={num(k, base)}
      max={max}
      tint={tint}
      note={note}
      limit={limit}
      compact={compact}
      change={editable ? (v) => put(k, v) : undefined}
    />
  );
  function field(
    k: string,
    label: string,
    kind: Kind = "text",
    parent?: string,
  ) {
    const card = parent ? f[parent] as Card : undefined;
    const value = parent
      ? card?.[k] ?? initial[parent.split(":")[0]]?.[k]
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
  const block = (title: string, children: ReactNode) => (
    <section className="sheetbox">
      <h3>{title}</h3>
      <div className="formgrid">{children}</div>
    </section>
  );
  function card(k: string) {
    const type = k.split(":")[0],
      c = (a: string, b: string, t: Kind = "text") => field(a, b, t, k);
    switch (type) {
      case "weapon":
        return (
          <>
            {c("name", "Arma")}
            {c("capacity", "Melhorias · ocupadas / limite")}
            <div className="ranges wide">
              {["CC", "C", "M", "L"].map((x) => c(x.toLowerCase(), x))}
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
            {c("quantity", "Quantidade", "num")}
            {c("effect", "Efeito / Melhorias / Capacidade", "long")}
          </>
        );
      case "condition":
        return <>{c("name", "Condição")}{c("active", "Ativa", "check")}</>;
      case "advantage":
        return (
          <>
            {c("name", "Vantagem")}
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
            {c("charge", "Carga resultante", "num")}
            {c("variant", "Versão", ["Fábrica", "Update", "Jailbreak"])}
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
  function list(type: string, label: string) {
    const keys = Object.keys(f).filter((k) => k.startsWith(type + ":"));
    if (!editable && !keys.length) return null;
    return (
      <section className="sheetbox">
        <h3>{titles[type]}</h3>
        {keys.map((k) => (
          <div key={k} className="formgrid itemcard">
            {card(k)}
            {editable && (
              <button
                className="remove"
                onClick={() => {
                  if (confirm("Remover esta entrada da ficha?")) put(k, null);
                }}
              >
                Remover
              </button>
            )}
          </div>
        ))}
        {editable && (
          <button
            className="additem"
            onClick={() =>
              put(type + ":" + crypto.randomUUID(), initial[type] ?? {})}
          >
            + {label}
          </button>
        )}
      </section>
    );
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
  const limit = num("limit"), shield = (f.shield ?? {}) as Card;
  if (!store.online) return null;
  return (
    <div className="sheet">
      <div className="sheetname">
        <h2>{person.name}</h2>
        {!editable && <small>Somente leitura</small>}
        <button onClick={backup}>Exportar ficha</button>
      </div>
      <nav aria-label="Seções da ficha">
        {["Operativo", "Arsenal", "Mapa Corporal"].map((s, i) => (
          <button
            key={s}
            aria-pressed={page === i}
            onClick={() => tab(i)}
          >
            {s}
          </button>
        ))}
      </nav>
      {page === 0 && (
        <>
          <div className="dashboard">
            {meter(
              "breath",
              "Fôlego perdido",
              12,
              "red",
              "8 · Limite     /     12 · Último Gás",
            )}
            {meter(
              "instability",
              "Instabilidade",
              12,
              "mint",
              num("instability") > limit
                ? "Excedente +" + (num("instability") - limit)
                : "× Segmentos perdidos",
              limit,
            )}
            {meter("adrenaline", "Adrenalina", 6)}
            {meter("hero", "Protagonismo", 3)}
            {meter("bullets", "Balas Letais", 6, "red")}
            {meter("evolution", "Evoluções", 3)}
          </div>
          {block(
            "Instabilidade e EGO",
            <>
              <div className="wide">
                {meter(
                  "limit",
                  "Limite de Instabilidade",
                  12,
                  "mint",
                  "Reduzir o limite preserva o valor atual.",
                )}
              </div>
              {field("instability", "Instabilidade atual", "num")}
              {field("ego", "EGO · doses", "num")}
              {field("egoUsed", "EGO neste episódio", "check")}
              {field("rupture", "Ruptura", "check")}
            </>,
          )}
          {block(
            "Condições",
            <div className="wide checks">
              {[
                ["wounded", "Ferido"],
                ["nervous", "Nervoso"],
                ["demoralized", "Desmoralizado"],
                ["distracted", "Distraído"],
                ["afraid", "Amedrontado"],
                ["exhausted", "Exausto"],
                ["collapse", "Colapso"],
              ].map(([k, t]) => field(k, t, "check"))}
            </div>,
          )}
          {list("condition", "Condição")}
          {block(
            "Identidade",
            <>
              {editable && <div className="wide">{editor}</div>}
              {field("age", "Idade", ["Jovem", "Adulto", "Idoso"])}
              {field("archetype", "Arquétipo")}
              {field("profile", "Perfil")}
              {field("job", "Profissão")}
              {field("mission", "Missão", "long")}
              {field("motto", "Lema", "long")}
              {field("flaw", "Defeito", "long")}
              {field("motivation", "Motivação pessoal", "long")}
            </>,
          )}
          <div className="stats">
            {attributes.map((group, i) => (
              <section key={group[0]} className="sheetbox">
                {group.map((name, j) => (
                  <div key={name}>
                    {meter(
                      "stat" + i + j,
                      name,
                      3,
                      "",
                      undefined,
                      3,
                      true,
                      j === 0 ? 2 : 1,
                    )}
                  </div>
                ))}
              </section>
            ))}
          </div>
        </>
      )}
      {page === 1 && (
        <>
          {list("advantage", "Vantagem")}
          {list("weapon", "Arma")}
          {block(
            "Equipamentos e Eurodólares",
            <>
              {field("equipment", "Equipamentos / Ferramentas", "long")}
              {field("storage", "Reserva / Local e itens", "long")}
              {field("extraAmmo", "Munição extra", "long")}
              {field("cash", "Saldo · eb", "num")}
            </>,
          )}
          {block("Armadura", card("armor"))}
          {block("Cyberdeck", card("deck"))}
          {list("item", "Item")}
          {list("experience", "Experiência")}
          {block(
            "Veículo",
            <>
              {field("vehicle", "Nome do veículo")}
              {field("vehicleType", "Tipo(s)")}
              {field("vehicleMods", "Modificações", "long")}
              {field("vehicleCapacity", "Capacidade")}
              <label className="check">
                <input
                  type="checkbox"
                  disabled={!editable || Number(shield.loss) > 3}
                  checked={!!shield.armored}
                  onChange={(e) =>
                    put("shield", { ...shield, armored: e.target.checked })}
                />Blindado +3
              </label>
              <div className="wide">
                {meter("speed", "Velocidade", 6)}
                <Meter
                  title="Blindagem perdida"
                  value={Number(shield.loss ?? 0)}
                  max={shield.armored ? 6 : 3}
                  tint="red"
                  change={editable
                    ? (v) => put("shield", { ...shield, loss: v })
                    : undefined}
                />
              </div>
            </>,
          )}
        </>
      )}
      {page === 2 && (
        <>
          {block(
            "Interface somática",
            <>
              <p className="wide">
                Neural Link Mnemosyne · obrigatório · Carga 0
              </p>
              {field("charge", "Carga instalada · 4 segura", "num")}
              {field("excess", "Excesso de carga", "num")}
            </>,
          )}
          {list("implant", "Implante")}
          {block(
            "Observações",
            <>
              {field("cyberNotes", "Observações de cyberware", "long")}
              {field(
                "fashion",
                "Fashionware / Observações · Próteses restaurativas de Carga 0",
                "long",
              )}
            </>,
          )}
        </>
      )}
    </div>
  );
}
