import { UiIcon, type UiIconName } from "./ui/UiIcon";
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
          <UiIcon name="minus" />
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
          <UiIcon name="plus" />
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
export function meterTarget(segment: number, value: number, min = 0) {
  return segment <= value ? Math.max(min, segment - 1) : segment;
}

export function Meter(
  {
    title,
    value,
    max,
    change,
    tint = "",
    icon,
    trackColor,
    note,
    limit = max,
    compact = false,
    variant = "default",
    roll,
    recent,
    setLimit,
    min = 0,
    unbounded = false,
    children,
    specialSegments = [],
    toggleSpecial,
    headerEnd,
    segmentRange,
  }: {
    title: string;
    value: number;
    max: number;
    change?: Setter;
    tint?: string;
    icon?: UiIconName;
    trackColor?: string;
    note?: string;
    limit?: number;
    compact?: boolean;
    variant?: "default" | "shield" | "speed" | "lightning" | "sparkle";
    roll?: () => void;
    recent?: ResourceChange;
    setLimit?: Setter;
    min?: number;
    unbounded?: boolean;
    children?: import("react").ReactNode;
    specialSegments?: readonly number[];
    toggleSpecial?: Setter;
    headerEnd?: import("react").ReactNode;
    segmentRange?: { start: number; end: number };
  },
) {
  const breath = title === "Fôlego perdido" && tint.includes("breath");
  const segments = unbounded ? Math.max(max, value) : max;
  const first = segmentRange?.start ?? 1;
  const last = Math.min(segmentRange?.end ?? segments, segments);
  return (
    <div style={trackColor && /^#[0-9a-f]{6}$/i.test(trackColor) ? { "--tone": trackColor } as import("react").CSSProperties : undefined} className={"meter " + tint + (compact ? " compact" : "") + (variant !== "default" ? " meter-" + variant : "")}>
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
          : <b>{icon && <UiIcon name={icon} />}{title}</b>}
        <RecentChange title={title} recent={recent} />
        {headerEnd ?? <output>{value}{!compact && <span>/ {limit}</span>}</output>}
      </div>
      <div
        role="group"
        aria-label={title}
        className={"track" + (segments > 15 || toggleSpecial || specialSegments.length ? " long" : "")}
      >
        {Array.from({ length: Math.max(0, last - first + 1) }, (_, i) => {
          const n = i + first;
          const special = specialSegments.includes(n);
          const filled = toggleSpecial ? special : n <= value;
          const marks = breath
            ? [n === 8 ? "L" : "", n === max ? "G" : ""].join("")
            : "";
          const cut = n > limit && variant !== "sparkle";
          return (
            <button
              type="button"
              key={n}
              style={variant === "speed" ? { "--speed-height": `${13 + 23 * Math.pow(i / 5, 1.7)}px`, "--speed-color": ["#70c77c","#a9ce66","#e4cf59","#f0a34e","#ef7754","#ef5266"][i] } as import("react").CSSProperties : undefined}
              disabled={!change && !toggleSpecial}
              aria-label={title + " " + n + (special ? " · Especial" : "")}
              aria-pressed={toggleSpecial ? special : n === value}
              title={special ? "Caixa especial " + n : marks === "LG"
                ? "Limite e Último Gás"
                : marks === "L"
                ? "Limite"
                : marks === "G"
                ? "Último Gás"
                : cut
                ? "Segmento riscado"
                : String(n)}
              className={[
                filled ? "lit" : "",
                special ? "special-breath" : "",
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
              onClick={() => toggleSpecial ? toggleSpecial(n) : change?.(meterTarget(n, value, min))}
            >
              {special ? <AdrenalineBolt /> : variant === "sparkle" ? <svg aria-hidden="true" viewBox="0 0 32 32" fill="currentColor" stroke="currentColor" strokeWidth="1.2" strokeLinejoin="round"><path d="M16 2 20 12 30 16 20 20 16 30 12 20 2 16 12 12Z"/></svg> : variant === "lightning" ? <AdrenalineBolt /> : variant === "shield" ? <svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinejoin="round"><path className="shield-body" d="M12 2 21 6v6c0 5-5 8-9 10-4-2-9-5-9-10V6z"/>{n <= value && <path d="M3 3 21 21" strokeWidth="2" />}</svg> : variant === "speed" ? <span aria-hidden="true" /> : marks || (cut ? "×" : "")}
            </button>
          );
        })}
      </div>
      {breath && (
        <>
          <small>{max >= 8 && "L · Limite (8)"}<span>G · Último Gás ({max})</span></small>
          <div className="breath-reminders">
            {max >= 8 && <span>+1 Condição</span>}
            <span>+2 Adrenalina</span>
          </div>
        </>
      )}
      {note && <small>{note}</small>}
      {children}
    </div>
  );
}
export function Chambers(
  { value, change, recent }: { value: number; change?: Setter; recent?: ResourceChange },
) {
  return (
    <div className="meter red chambers">
      <div>
        <b><UiIcon name="bullet" />Balas Letais</b>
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

export function AdrenalineBolt() { return <svg aria-hidden="true" viewBox="0 0 24 32" fill="currentColor" stroke="currentColor" strokeWidth="1.2" strokeLinejoin="round"><path d="M14 2 3 18h9l-2 12 11-17h-9l2-11Z"/></svg>; }
