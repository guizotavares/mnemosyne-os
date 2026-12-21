import { UiIcon } from "./ui/UiIcon";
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
                  <UiIcon name="close" />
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
          <UiIcon name="plus" /> Modificação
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
