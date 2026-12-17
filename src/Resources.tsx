import type { Card, Value, ResourceChange } from "./useSheets";

export const capacities = {
  breathMax: 12,
  adrenalineMax: 6,
  heroMax: 3,
  evolutionMax: 3,
};
export const conditions = [
  ["wounded", "Ferido", "−1 Físico"],
  ["nervous", "Nervoso", "−1 Reflexos"],
  ["demoralized", "Desmoralizado", "−1 Presença"],
  ["distracted", "Distraído", "−1 Foco"],
  ["afraid", "Amedrontado", "−1 Instinto"],
  ["exhausted", "Exausto", "Sem penalidade"],
  ["collapse", "Colapso", "−1 adicional em todos os atributos"],
];
export function activeConditions(f: Record<string, Value>) {
  return conditions.filter(([key]) => f[key]).concat(
    Object.entries(f).flatMap(([key, value]) => {
      const c = value as Card;
      return key.startsWith("condition:") && c?.active
        ? [[key, String(c.name || "Condição"), String(c.effect || "")]]
        : [];
    }),
  );
}
type Setter = (v: number) => void;
export function Counter(
  { title, value, change, min = 0, max = 2147483647 }: {
    title: string;
    value: number;
    change?: Setter;
    min?: number;
    max?: number;
  },
) {
  return (
    <span className="stepper">
      {change && (
        <button
          type="button"
          aria-label={"Diminuir " + title}
          disabled={value <= min}
          onClick={() => change(value - 1)}
        >
          −
        </button>
      )}
      <b>{value}</b>
      {change && (
        <button
          type="button"
          aria-label={"Aumentar " + title}
          disabled={value >= max}
          onClick={() => change(value + 1)}
        >
          +
        </button>
      )}
    </span>
  );
}
export function RecentChange({title, recent}: {title:string; recent?: ResourceChange}) {
  if (!recent) return null;
  const at = new Date(recent.time);
  return <details className="recent">
    <summary aria-label={"Última alteração de " + title} title={"Última alteração de " + title}>↶</summary>
    <small>
      {recent.before} → {recent.after}
      <time dateTime={at.toISOString()}>
        {at.toLocaleString("pt-BR", { dateStyle: "short", timeStyle: "short" })}
      </time>
    </small>
  </details>;
}
export function Meter(
  {
    title,
    value,
    max,
    change,
    tint = "",
    note,
    limit = max,
    compact = false,
    roll,
    recent,
    setLimit,
    min = 0,
    unbounded = false,
  }: {
    title: string;
    value: number;
    max: number;
    change?: Setter;
    tint?: string;
    note?: string;
    limit?: number;
    compact?: boolean;
    roll?: () => void;
    recent?: ResourceChange;
    setLimit?: Setter;
    min?: number;
    unbounded?: boolean;
  },
) {
  const breath = title === "Fôlego perdido" && tint.includes("breath");
  return (
    <div className={"meter " + tint + (compact ? " compact" : "")}>
      <div>
        {roll
          ? (
            <button
              type="button"
              className="roll-stat"
              title={"Rolar " + title}
              onClick={roll}
            >
              {title}
            </button>
          )
          : <b>{title}</b>}
        <RecentChange title={title} recent={recent} />
        <output>{value}{!compact && <span>/ {limit}</span>}</output>
      </div>
      <div
        role="group"
        aria-label={title}
        className={"track" + (max > 15 ? " long" : "")}
      >
        {Array.from({ length: max }, (_, i) => {
          const n = i + 1;
          const marks = breath
            ? [n === 8 ? "L" : "", n === max ? "G" : ""].join("")
            : "";
          const cut = n > limit;
          return (
            <button
              type="button"
              key={n}
              disabled={!change}
              aria-label={title + " " + n}
              aria-pressed={n === value}
              title={marks === "LG"
                ? "Limite e Último Gás"
                : marks === "L"
                ? "Limite"
                : marks === "G"
                ? "Último Gás"
                : cut
                ? "Segmento riscado"
                : String(n)}
              className={[
                n <= value ? "lit" : "",
                cut ? "cut" : "",
                marks ? "boundary" : "",
                tint === "trace"
                  ? n <= 2 ? "green" : n < 6 ? "yellow" : "red"
                  : "",
              ].join(" ")}
              onContextMenu={setLimit
                ? (e) => {
                  e.preventDefault();
                  setLimit(cut ? n : n - 1);
                }
                : undefined}
              onClick={() => change?.(n <= value ? Math.max(min, n - 1) : n)}
            >
              {marks || (cut ? "×" : "")}
            </button>
          );
        })}
      </div>
      {breath && (
        <small>
          {max >= 8 && "L · Limite (8)"}
          <span>G · Último Gás ({max})</span>
        </small>
      )}
      {note && <small>{note}</small>}
      {change && !compact && (
        <div className={"precision" + (unbounded ? " always" : "")}>
          <Counter
            title={title}
            value={value}
            min={min}
            change={change}
            max={unbounded ? undefined : max}
          />
        </div>
      )}
    </div>
  );
}
export function Chambers(
  { value, change, recent }: { value: number; change?: Setter; recent?: ResourceChange },
) {
  return (
    <div className="meter red chambers">
      <div>
        <b>Balas Letais</b>
        <RecentChange title="Balas Letais" recent={recent} />
        <output>
          {value}
          <span>/ 6</span>
        </output>
      </div>
      <div className="dial" role="group" aria-label="Balas Letais">
        {Array.from(
          { length: 6 },
          (_, i) => (
            <span key={i} style={{ rotate: i * 60 + "deg" }}>
              <button
                type="button"
                style={{ rotate: -i * 60 + "deg" }}
                disabled={!change}
                aria-label={"Balas Letais " + (i + 1)}
                aria-pressed={value > i}
                onClick={() => change?.(value > i ? i : i + 1)}
              >
                {i + 1}
              </button>
            </span>
          ),
        )}
      </div>
      {change && (
        <button
          type="button"
          className="call"
          onClick={() =>
            window.dispatchEvent(
              new CustomEvent("mn-roulette", { detail: value }),
            )}
        >
          Roleta da Morte
        </button>
      )}
    </div>
  );
}
