import { useEffect, useReducer, useState } from "react";
import { db } from "./api";
export type Scalar = number | string | boolean;
export type Card = Record<string, Scalar>;
export type Value = Scalar | Card | null;
type Row = {
  character_id: string;
  field: string;
  value: Value;
  version: number;
  created_at: string;
};
type Draft = { row: Row; running?: boolean; timer?: number; error?: string };
const key = (id: string, field: string) => id + "/" + field;
function timeoutSignal(ms: number) {
  if (typeof AbortSignal.timeout === "function") return AbortSignal.timeout(ms);
  const controller = new AbortController();
  setTimeout(() => controller.abort(), ms);
  return controller.signal;
}
// PostgreSQL jsonb may send a card's properties in a different order.
function sameValue(a: Value, b: Value) {
  if (a === b) return true;
  if (!a || !b || typeof a !== "object" || typeof b !== "object") return false;
  return Object.keys(a).length === Object.keys(b).length &&
    Object.keys(a).every((k) => a[k] === b[k]);
}
// One outstanding write per field. Subsequent taps replace only the queued value.
class Sheets {
  saved = new Map<string, Row>();
  edits = new Map<string, Draft>();
  online = false;
  failed = false;
  private refreshId = 0;
  render = () => {};
  merge = (r: Row) => {
    const k = key(r.character_id, r.field);
    if ((this.saved.get(k)?.version ?? 0) < r.version) this.saved.set(k, r);
  };
  refresh = async () => {
    const request = ++this.refreshId;
    const rows: Row[] = [];
    for (;;) {
      const { data, error } = await db!.from("sheet_fields").select("*").order(
        "character_id",
      ).order("field").range(rows.length, rows.length + 999)
        .abortSignal(timeoutSignal(15000));
      if (request !== this.refreshId) return;
      if (error) {
        this.failed = true;
        this.render();
        return;
      }
      rows.push(...data);
      if (data.length < 1000) break;
    }
    rows.forEach(this.merge);
    this.failed = false;
    this.online = true;
    this.render();
  };
  rows(id: string) {
    const result: Record<string, Value> = {};
    const map = new Map(this.saved);
    for (const [k, d] of this.edits) map.set(k, d.row);
    for (
      const r of [...map.values()].filter((r) =>
        r.character_id === id && r.value !== null
      ).sort((a, b) => a.created_at.localeCompare(b.created_at))
    ) result[r.field] = r.value;
    return result;
  }
  edit(id: string, field: string, value: Value, delay = 0) {
    const k = key(id, field);
    const draft = this.edits.get(k) ??
      {
        row: this.saved.get(k) ??
          {
            character_id: id,
            field,
            value,
            version: 0,
            created_at: new Date().toISOString(),
          },
      };
    draft.row = { ...draft.row, value };
    this.edits.set(k, draft);
    clearTimeout(draft.timer);
    if (!delay) void this.flush(k);
    else draft.timer = window.setTimeout(() => void this.flush(k), delay);
    this.render();
  }
  async flush(k: string) {
    const d = this.edits.get(k);
    if (!d || d.running || d.error) return;
    clearTimeout(d.timer);
    const r = d.row;
    if (r.value === null && !r.version) {
      this.edits.delete(k);
      this.render();
      return;
    }
    d.running = true;
    const { data, error } = await db!.rpc("save_sheet", {
      p_id: r.character_id,
      p_field: r.field,
      p_value: r.value,
      p_version: r.version,
    }).abortSignal(timeoutSignal(15000));
    if (error?.code === "40001") {
      // Keep the write lock until the current version is known. A failed
      // reread must allow retry, never offer to overwrite an unknown value.
      const current = await db!.from("sheet_fields").select("*")
        .eq("character_id", r.character_id).eq("field", r.field)
        .abortSignal(timeoutSignal(10000)).maybeSingle();
      if (current.data) this.merge(current.data);
      const remote = this.saved.get(k);
      d.running = false;
      if (!remote || remote.version <= r.version) {
        d.error = "Falha ao consultar o valor da mesa";
      } else if (sameValue(remote.value, d.row.value)) {
        this.finish(k, d, d.row, remote);
      } else if (sameValue(remote.value, r.value)) {
        this.finish(k, d, r, remote);
      } else d.error = "Conflito";
    } else {
      d.running = false;
      if (error) {
        d.error = error.code === "22023" ? "Valor inválido" : "Falha ao salvar";
      } else this.finish(k, d, r, Array.isArray(data) ? data[0] : data);
    }
    this.render();
  }
  finish(k: string, d: Draft, r: Row, receipt: Row) {
    this.merge(receipt);
    if (r === d.row) this.edits.delete(k);
    else {
      d.row = { ...d.row, version: receipt.version };
      void this.flush(k);
    }
  }
  decide(k: string, keep: boolean) {
    const d = this.edits.get(k);
    if (!d || d.running || !d.error) return;
    if (keep) {
      if (d.error === "Conflito") {
        const saved = this.saved.get(k);
        if (!saved) return;
        if (saved.value === null) {
          this.edits.delete(k);
          if (d.row.value !== null) {
            this.edit(
              d.row.character_id,
              d.row.field.split(":")[0] + ":" + crypto.randomUUID(),
              d.row.value,
            );
          }
          this.render();
          return;
        }
        d.row = { ...d.row, version: saved.version };
      }
      d.error = undefined;
      void this.flush(k);
    } else this.edits.delete(k);
    this.render();
  }
}
export function useSheets() {
  const [store] = useState(() => new Sheets());
  const [, draw] = useReducer((x) => x + 1, 0);
  useEffect(() => {
    store.render = draw;
    const refresh = () => void store.refresh();
    const channel = db!.channel("fichas").on("postgres_changes", {
      event: "*",
      schema: "public",
      table: "sheet_fields",
    }, (p) => {
      store.merge(p.new as Row);
      draw();
    }).subscribe((status) => {
      if (status === "SUBSCRIBED") refresh();
    });
    refresh();
    const tick = setInterval(() => {
      if (!document.hidden) refresh();
    }, 30000);
    const warn = (e: BeforeUnloadEvent) => {
      if (store.edits.size) {
        e.preventDefault();
        e.returnValue = true;
      }
    };
    window.addEventListener("beforeunload", warn);
    window.addEventListener("focus", refresh);
    window.addEventListener("online", refresh);
    return () => {
      clearInterval(tick);
      store.render = () => {};
      window.removeEventListener("beforeunload", warn);
      window.removeEventListener("focus", refresh);
      window.removeEventListener("online", refresh);
      void db!.removeChannel(channel);
    };
  }, [store]);
  return store;
}
export type Store = ReturnType<typeof useSheets>;
