import cyberwareScan from "./assets/cyberware-scan.webp";
import { Select } from "./ui/Select";
import { RichTextView } from "./RichTextView";
import type { Card } from "./useSheets";
export const colors: Record<string, string> = {
  Violeta: "#bf9bff",
  Turquesa: "#57daca",
  Ouro: "#fbd044",
  Rosa: "#ff88bd",
  Verde: "#72d6a3",
  Azul: "#81c4ff",
};
export const experience: Record<string, string> = {
  Conquista: colors.Ouro,
  Cicatriz: "#ff7189",
  Vínculo: colors.Turquesa,
  Reputação: colors.Violeta,
};
const values = [
  "-3",
  "-2",
  "-1",
  "0",
  "+1",
  "+2",
  "+3",
  "-3A",
  "-2A",
  "-1A",
  "+1A",
  "+2A",
  "+3A",
  "X",
];
function tone(s: string) {
  return s === "X"
    ? "blocked"
    : s.endsWith("A")
    ? "bet"
    : s.startsWith("+")
    ? "positive"
    : s.startsWith("-")
    ? "negative"
    : "";
}
export function Ranges(
  { card, change }: { card: Card; change?: (k: string, v: string) => void },
) {
  return (
    <div className="ranges wide">
      {["CC", "C", "M", "L"].map((label) => {
        const key = label.toLowerCase(), raw = String(card[key] ?? "").trim();
        const v = !raw || raw === "A" || raw === "—" || raw === "–" || raw === "-" ? "0" : raw;
        return (
          <label key={key}>
            {label}
            <Select
              aria-label={label}
              className={tone(v)}
              disabled={!change}
              value={v}
              onChange={(e) => change?.(key, e.target.value)}
            >
              {(v && !values.includes(v) ? [...values, v] : values).map((x) => (
                <option className={tone(x)} key={x}>{x}</option>
              ))}
            </Select>
          </label>
        );
      })}
    </div>
  );
}
export function Mods(
  { value, change }: { value: string; change?: (v: string) => void },
) {
  if (!change && value.startsWith("mn-rich:v1:")) return <div className="modlines wide"><strong>Modificações</strong><RichTextView value={value} /></div>;
  const rows = value.split("\n");
  while (rows.length < 2) rows.push("");
  if (!change && !value.trim()) return null;
  return (
    <div className="modlines wide">
      <strong>Modificações</strong>
      {rows.map((t, i) =>
        change
          ? (
            <div key={i}>
              <input
                aria-label={"Modificação " + (i + 1)}
                value={t}
                maxLength={Math.max(0, 19999 - value.length + t.length)}
                onChange={(e) => {
                  rows[i] = e.target.value;
                  change(rows.join("\n"));
                }}
              />
              {rows.length > 2 && (
                <button
                  type="button"
                  aria-label={"Excluir modificação " + (i + 1)}
                  onClick={() =>
                    change(rows.filter((_, j) => i !== j).join("\n"))}
                >
                  ×
                </button>
              )}
            </div>
          )
          : t && <p key={i}>{t}</p>
      )}
      {change && (
        <button
          type="button"
          disabled={rows.join("\n").length >= 20000}
          onClick={() => change([...rows, ""].join("\n"))}
        >
          + Modificação
        </button>
      )}
    </div>
  );
}
export function Ammo({ card }: { card: Card }) {
  const n = Number(card.reserve ?? 0);
  return (
    <span className="rounds" aria-hidden="true">
      {Array.from(
        { length: Math.max(1, Math.min(n, 8)) },
        (_, i) => (
          <svg
            key={i}
            width="14"
            height="24"
            opacity={n ? 1 : .35}
            viewBox="0 0 14 24"
            fill="currentColor"
          >
            {card.unit === "Unidades"
              ? (
                <path d="M4 10Q4 4 7 1Q10 4 10 10ZM3 11H11V20H3ZM3 21H11V23H3Z" />
              )
              : (
                <path
                  fillRule="evenodd"
                  d="M4 1H14L10 23H0ZM6 5L4 17H6L8 5Z"
                />
              )}
          </svg>
        ),
      )}
    </span>
  );
}
// Coordinates follow the original anatomical scan (percentage of its frame).
const points: [string, number, number][] = [
  ["Cérebro", 50, 5],
  ["Olhos", 53, 7.5],
  ["Sistema Nervoso", 50, 15],
  ["Coração", 54, 22],
  ["Braços", 33, 26],
  ["Corpo", 50, 35],
  ["Mãos", 19, 47],
  ["Pele", 66, 19],
  ["Pernas", 42, 57],
  ["Esqueleto", 60, 68],
];
export function Neural(
  { implants, category, filter }: { implants: Card[]; category: string; filter: (name: string) => void },
) {
  const load = implants.reduce((total, c) => total + Number(c.charge ?? 0), 0);
  const regions = points.map(([name, x, y]) => ({
    name, x, y, count: implants.filter((c) => c.category === name).length,
  }));
  return (
    <section className="sheetbox neural">
      <h3>Cyberware <small>{implants.length} implantes</small></h3>
      <div className="neural-telemetry">
        <div><b>Carga neural</b><output className={load > 4 ? "overload" : ""}>{load}<span> / 4</span></output></div>
        <div className="loadbar" aria-hidden="true">
          {Array.from({ length: Math.max(4, load) }, (_, i) => (
            <i key={i} className={i < load ? i < 4 ? "safe" : "excess" : ""} />
          ))}
        </div>
        <small className={load > 4 ? "overload" : ""}>Carga segura 4 · {load > 4 ? "Excesso +" + (load - 4) : "Sem excesso"}</small>
      </div>
      <div className="neural-map">
        <div className="neural-scan">
          <img src={cyberwareScan} width="600" height="900" alt="Scan anatômico humano de corpo inteiro" />
          <svg viewBox="0 0 100 150" aria-hidden="true">
            {regions.filter(r => r.count > 0 || category === r.name).map(({name, x, y}) => (
              <g key={name} className={category === name ? "selected" : ""}>
                <circle cx={x} cy={y * 1.5} r="2.1" />
                <circle cx={x} cy={y * 1.5} r=".65" />
              </g>
            ))}
          </svg>
          <span className="scan-caption">Mapa corporal</span>
        </div>
        <div className="neural-regions" role="group" aria-label="Regiões corporais">
          {regions.map(({name, count}) => (
            <button key={name} type="button" aria-label={"Filtrar " + name} aria-pressed={category === name}
              disabled={!count && category !== name && !implants.length} onClick={() => filter(name)}
              className={count ? "installed" : ""}>
              <span>{name}</span><b>{count}</b>
            </button>
          ))}
        </div>
      </div>
    </section>
  );
}
