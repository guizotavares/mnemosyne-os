import type { Value } from "./useSheets.ts";
export type Row = {
  character_id: string;
  field: string;
  value: Value;
  version: number;
  created_at: string;
  previous_amount?: number | null;
  amount_changed_at?: string | null;
  revive?: boolean;
  tab?: string;
  time?: number;
};
export const fieldKey = (r: Row) => r.character_id + "/" + r.field;
const uuid = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;
const scalar = (v: unknown) =>
  typeof v === "string" || typeof v === "boolean" || Number.isSafeInteger(v);
export function parseRow(raw: string, own: string | null): Row {
  const r = JSON.parse(raw), v = r?.value;
  if (
    !r || !uuid.test(r.character_id) || (own && r.character_id !== own) ||
    typeof r.field !== "string" ||
    !(/^[a-zA-Z][a-zA-Z0-9]*(?::[0-9a-f-]{36})?$/.test(r.field)) ||
    r.field.length > 80 ||
    typeof r.created_at !== "string" ||
    !Number.isFinite(Date.parse(r.created_at)) ||
    !Number.isSafeInteger(r.version) || r.version < 0 ||
    (r.tab !== undefined && !uuid.test(r.tab)) ||
    (r.time !== undefined && !Number.isSafeInteger(r.time)) ||
    !(scalar(v) || v === null ||
      typeof v === "object" && !Array.isArray(v) &&
        Object.values(v).every(scalar))
  ) throw Error("Registro ilegível");
  const card = r.field.includes(":") ||
    ["deck", "armor", "shield"].includes(r.field);
  if (
    card !== (typeof v === "object") || v === null && !r.field.includes(":")
  ) throw Error("Tipo inválido");
  if (
    /^(breath|instability|adrenaline|evolution|cash|limit|hero|ego|speed|bullets|stat\d\d|\w+Max)$/
      .test(r.field) && !Number.isInteger(v)
  ) throw Error("Número inválido");
  if (
    r.revive !== undefined &&
    (typeof r.revive !== "boolean" ||
      r.revive && (!v || !r.field.includes(":") || !r.version))
  ) throw Error("Restauração inválida");
  if (
    r.field.includes(":") &&
    (!uuid.test(r.field.split(":")[1]) ||
      !/^(item|weapon|melee|condition|implant|contact|companion|advantage|experience):/
        .test(r.field))
  ) throw Error("Registro inválido");
  if (
    /^(wounded|nervous|demoralized|distracted|afraid|exhausted|collapse|rupture|egoUsed|deckHidden|vehicleHidden)$/
      .test(r.field) && typeof v !== "boolean"
  ) throw Error("Marcação inválida");
  if (
    r.field.startsWith("order") &&
    (typeof v !== "string" ||
      !v.split(",").every((x: string) =>
        !x || /^[a-z]+:[a-f0-9-]{36}$/.test(x)
      ))
  ) throw Error("Ordem inválida");
  if (
    typeof v === "number" && v < 0 || /Max$/.test(r.field) && (v < 1 || v > 99)
  ) throw Error("Quantidade inválida");
  return r;
}
export function reconcile(entries: [string, string][], own: string | null) {
  const groups = new Map<
      string,
      { storage: string; row: Row; raw: string }[]
    >(),
    bad = new Map<string, string>();
  for (const [storage, raw] of entries) {
    try {
      const row = parseRow(raw, own), k = fieldKey(row);
      const items = groups.get(k) ?? [];
      items.push({ storage, row, raw });
      groups.set(k, items);
    } catch {
      bad.set(storage, raw);
    }
  }
  for (const list of groups.values()) {
    list.sort((a, b) =>
      (b.row.time ?? Date.parse(b.row.created_at)) -
        (a.row.time ?? Date.parse(a.row.created_at)) ||
      a.storage.localeCompare(b.storage)
    );
  }
  return { groups, bad };
}
