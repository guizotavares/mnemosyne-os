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
const points: [string, number, number][] = [
  ["Cérebro", 160, 30],
  ["Olhos", 170, 41],
  ["Sistema Nervoso", 160, 83],
  ["Coração", 175, 104],
  ["Braços", 115, 125],
  ["Corpo", 172, 148],
  ["Mãos", 97, 210],
  ["Pele", 205, 116],
  ["Pernas", 135, 272],
  ["Esqueleto", 176, 241],
];
export function Neural(
  { implants, filter }: { implants: Card[]; filter: (name: string) => void },
) {
  const load = implants.reduce((total, c) => total + Number(c.charge ?? 0), 0);
  return (
    <section className="sheetbox neural">
      <h3>
        Carga neural <span>{load} / 4</span>
      </h3>
      <div className="loadbar">
        {Array.from(
          { length: Math.max(4, load) },
          (_, i) => (
            <i key={i} className={i < load ? i < 4 ? "safe" : "excess" : ""} />
          ),
        )}
      </div>
      <small>
        Carga segura 4 · {load > 4 ? "Excesso +" + (load - 4) : "Sem excesso"}
      </small>
      <svg
        viewBox="0 0 320 355"
        className="anatomy"
        aria-label="Mapa corporal de implantes"
      >
        <defs>
          <linearGradient id="shell">
            <stop stopColor="#30243f" />
            <stop offset=".55" stopColor="#5b467a" />
            <stop offset="1" stopColor="#231d30" />
          </linearGradient>
          <pattern
            id="mesh"
            width="20"
            height="20"
            patternUnits="userSpaceOnUse"
          >
            <path d="M20 0H0V20" fill="none" stroke="#bf9bff" opacity=".13" />
          </pattern>
        </defs>
        <rect width="320" height="355" fill="url(#mesh)" />
        <g stroke="#bb9aec" fill="url(#shell)" strokeLinejoin="round">
          <path d="M143 30Q144 11 160 12Q177 12 177 30L174 49L165 59H155L146 49Z" />
          {[1, -1].map((dir) => (
            <g
              key={dir}
              transform={dir === 1 ? "" : "translate(320) scale(-1 1)"}
            >
              <path d="M160 60H151L149 69L124 78L131 118L140 140L136 170L160 189Z" />
              <path d="M124 78Q111 79 111 103L106 142L112 146L123 125L130 100Z M105 146L115 151L103 193L93 192L97 165Z M93 195L103 197L105 210L101 207L97 222L89 217Z" />
              <path d="M136 172L157 190L148 253L133 253L128 202Z M133 258L148 258L140 319L129 319L126 283Z M128 322H140V336H116L118 330Z" />
              <path
                d="M136 87L160 97M130 112L160 124M139 138L160 148M137 159L160 169M138 194L142 231L135 245M137 267L132 308M145 38L160 42"
                stroke="#c8adff"
                fill="none"
              />
            </g>
          ))}
        </g>
        {points.map(([name, x, y], i) => {
          const count = implants.filter((c) => c.category === name).length;
          const right = i % 2 === 1,
            end = right ? 226 : 94,
            h = 28 + Math.floor(i / 2) * 65;
          return count > 0 && (
            <g
              key={name}
              role="button"
              tabIndex={0}
              aria-label={"Filtrar " + name}
              onClick={() => filter(name)}
              onKeyDown={(e) => {
                if (["Enter", " "].includes(e.key)) {
                  e.preventDefault();
                  filter(name);
                }
              }}
            >
              <path
                d={`M${x} ${y} L${right ? 213 : 107} ${h} H${end} m${
                  right ? -4 : 4
                } -4 L${end} ${h} l${right ? -4 : 4} 4`}
                stroke="#57daca"
                fill="none"
              />
              <circle cx={x} cy={y} r="4" fill="#57daca" stroke="#161220" />
              <rect
                x={right ? 226 : 1}
                y={h - 15}
                width="93"
                height="30"
                fill="#2c243e"
                stroke="#9477bc"
              />
              <text
                textAnchor="middle"
                x={right ? 272 : 48}
                y={h + 3}
                fontSize={name.length > 12 ? 8 : 11}
                fill="white"
              >
                {name} · {count}
              </text>
            </g>
          );
        })}
      </svg>
      <small>Neural Link Mnemosyne · Carga 0</small>
    </section>
  );
}
