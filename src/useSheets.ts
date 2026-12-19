import { initialValue } from "./stats";
export type ResourceChange = { before: number; after: number; time: number };
type Op = {
  id: string;
  field: string;
  before: Value;
  after: Value;
  time: number;
  version: number;
};
import { useEffect, useReducer, useState } from "react";
import { db } from "./api";
export type Scalar = number | string | boolean;
export type Card = Record<string, Scalar>;
export type Value = Scalar | Card | null;
import { campaign, tabId } from "./local";
import { reconcile, type Row } from "./queue";
type Draft = {
  storage?: string;
  raw?: string;
  row: Row;
  running?: boolean;
  timer?: number;
  error?: string;
};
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
  inProgress = new Map<symbol, string>();
  online = false;
  failed = false;
  private refreshId = 0;
  private prefix: string;
  disposed = false;
  cacheFailed = false;
  confirmed = false;
  scope: string;
  lastSync = 0;
  // Local write receipts are not a full refresh of the table.
  lastRefresh = 0;
  corrupt = new Map<string, string>();
  alternatives = new Map<string, Draft[]>();
  private legacy: string;
  private own: string | null;
  constructor(uid: string, own: string | null) {
    this.own = own;
    this.scope = campaign() + "." + uid + "." + (own ?? "director");
    this.prefix = "mn.sheet.v2." + this.scope + ".";
    this.legacy = "mn.sheet." + uid + "." + (own ?? "director") + ".";
    this.scan(true);
  }
  relevant = (s: string) =>
    s.startsWith(this.prefix) || s.startsWith(this.legacy);
  scan(initial = false) {
    try {
      const records = Object.keys(localStorage).filter(this.relevant).map((
        s,
      ): [string, string] => [s, localStorage.getItem(s) ?? ""]);
      const { groups, bad } = reconcile(records, this.own);
      this.corrupt = bad;
      for (const [k, d] of this.edits) {
        if (d.running || !d.raw || !d.storage) continue;
        if (
          !groups.get(k)?.some((x) =>
            x.storage === d.storage && x.raw === d.raw
          )
        ) {
          clearTimeout(d.timer);
          this.edits.delete(k);
        }
      }
      this.alternatives.clear();
      for (const [k, list] of groups) {
        const current = this.edits.get(k);
        if (current?.running) {
          const rest = list.filter((x) => x.storage !== current.storage);
          if (rest.length) this.alternatives.set(k, rest);
          continue;
        }
        const primary = current ??
          { ...list[0], error: initial ? "Pendente" : "Outra aba" };
        const other = list.filter((x) => x.storage !== primary.storage);
        if (other.length || primary.error === "Várias edições") {
          primary.error = "Várias edições";
          this.alternatives.set(k, other);
        }
        this.edits.set(k, primary);
      }
    } catch {
      this.cacheFailed = true;
    }
  }
  discardBad(storage: string) {
    try {
      if (localStorage.getItem(storage) === this.corrupt.get(storage)) {
        localStorage.removeItem(storage);
      }
      this.scan();
      this.render();
    } catch {
      this.cacheFailed = true;
      this.render();
    }
  }
  cache(d: Draft) {
    try {
      // Never write into another tab's journal or resurrect an already resolved key.
      if (
        !d.storage || d.row.tab !== tabId ||
        d.raw !== localStorage.getItem(d.storage)
      ) {
        d.storage = this.prefix + crypto.randomUUID();
      }
      d.row = { ...d.row, tab: tabId, time: Date.now() };
      const raw = JSON.stringify(d.row);
      localStorage.setItem(d.storage, raw);
      d.raw = raw;
    } catch {
      d.raw = undefined;
      this.cacheFailed = true;
    }
  }
  removeEntry(d: Draft) {
    clearTimeout(d.timer);
    if (!d.storage) return;
    try {
      if (localStorage.getItem(d.storage) === d.raw) {
        localStorage.removeItem(d.storage);
      }
    } catch {
      this.cacheFailed = true;
    }
  }
  clear(k: string) {
    const d = this.edits.get(k);
    if (d) this.removeEntry(d);
    this.edits.delete(k);
    if (this.alternatives.has(k)) this.scan();
  }
  resolve(k: string, index: number) {
    const d = this.edits.get(k);
    if (!d || d.running) return;
    const choices = [d, ...this.alternatives.get(k) ?? []];
    try {
      if (
        choices.some((x) =>
          x.storage && x.raw && localStorage.getItem(x.storage) !== x.raw
        )
      ) {
        this.scan();
        this.render();
        return;
      }
    } catch {
      this.cacheFailed = true;
      return;
    }
    const chosen = choices[index];
    for (const x of choices) if (x !== chosen) this.removeEntry(x);
    this.alternatives.delete(k);
    if (!chosen) {
      this.edits.delete(k);
      this.render();
      return;
    }
    this.edits.set(k, chosen);
    const saved = this.saved.get(k);
    chosen.error = saved && saved.version !== chosen.row.version
      ? "Conflito"
      : undefined;
    if (!chosen.error) void this.flush(k);
    this.render();
  }
  render = () => {};
  recent = new Map<string, ResourceChange>();
  merge = (r: Row) => {
    const k = key(r.character_id, r.field);
    const prev = this.saved.get(k);
    if ((prev?.version ?? 0) >= r.version) return;
    if (r.amount_changed_at !== undefined) {
      const after = r.field === "shield"
        ? Number((r.value as Card | null)?.loss ?? 0)
        : r.value;
      if (typeof r.previous_amount === "number" && typeof after === "number" && r.amount_changed_at) {
        this.recent.set(k, {
          before: r.previous_amount,
          after,
          time: Date.parse(r.amount_changed_at),
        });
      } else this.recent.delete(k);
    } else if (this.online && typeof r.value === "number") {
      // Compatibility during a rolling update from the first beta.
      const before = prev?.value ?? initialValue(r.field, r.value);
      if (typeof before === "number" && before !== r.value) {
        this.recent.set(k, { before, after: r.value, time: Date.now() });
      }
    }
    this.saved.set(k, r);
  };
  refresh = async () => {
    if (this.disposed) return;
    const request = ++this.refreshId;
    const rows: Row[] = [];
    try {
      for (;;) {
        const { data, error } = await db!.from("sheet_fields").select("*").order(
          "character_id",
        ).order("field").range(rows.length, rows.length + 999)
          .abortSignal(timeoutSignal(15000));
        if (this.disposed || request !== this.refreshId) return;
        if (error || !data) throw error ?? Error("Resposta vazia da mesa");
        rows.push(...data);
        if (data.length < 1000) break;
      }
    } catch {
      if (this.disposed || request !== this.refreshId) return;
      this.failed = true;
      this.render();
      return;
    }
    rows.forEach(this.merge);
    this.lastRefresh = this.lastSync = Date.now();
    this.failed = false;
    for (const [k, d] of this.edits) {
      if (
        !d.running &&
        (!d.error ||
          ["Pendente", "Falha ao salvar", "Falha ao consultar o valor da mesa"]
            .includes(d.error))
      ) {
        d.error = undefined;
        void this.flush(k);
      }
    }
    this.online = true;
    this.render();
  };
  rows(id: string, confirmed = false) {
    const result: Record<string, Value> = {};
    const map = new Map(this.saved);
    if (!confirmed) { for (const [k, d] of this.edits) map.set(k, d.row); }
    for (
      const r of [...map.values()].filter((r) =>
        r.character_id === id && r.value !== null
      ).sort((a, b) => a.created_at.localeCompare(b.created_at))
    ) result[r.field] = r.value;
    return result;
  }
  history: Op[] = [];
  future: Op[] = [];
  move(redo = false) {
    const from = redo ? this.future : this.history,
      to = redo ? this.history : this.future;
    const op = from.at(-1);
    if (!op) return "Sem alterações disponíveis.";
    const k = key(op.id, op.field),
      waiting = this.edits.get(k),
      saved = this.saved.get(k);
    const expected = redo ? op.before : op.after,
      target = redo ? op.after : op.before;
    if (waiting?.running) return "Aguarde a confirmação da mesa.";
    if (
      this.alternatives.has(k) ||
      waiting?.error && waiting.error !== "Pendente" ||
      (saved?.version ?? 0) !== op.version ||
      !sameValue((waiting?.row ?? saved)?.value ?? null, expected)
    ) {
      from.pop();
      return "O valor mudou em outra edição. Mantive a versão atual.";
    }
    from.pop();
    to.push(op);
    this.edit(op.id, op.field, target, 0, false);
    return redo ? "Alteração refeita." : "Alteração desfeita.";
  }
  edit(id: string, field: string, value: Value, delay = 0, remember = true) {
    const k = key(id, field), old = this.edits.get(k);
    if (remember && field !== "portrait") {
      const saved = this.saved.get(k);
      const before = (old?.row ?? saved)?.value ?? initialValue(field, value);
      if (!sameValue(before, value)) {
        const last = this.history.at(-1),
          time = Date.now(),
          version = saved?.version ?? 0;
        if (
          last && last.id === id && last.field === field &&
          time - last.time < 750 && last.version === version &&
          sameValue(last.after, before) && value !== null && before !== null
        ) {
          last.after = value;
          last.time = time;
        } else {this.history.push({
            id,
            field,
            before,
            after: value,
            time,
            version,
          });}
        if (this.history.length > 48) this.history.shift();
        this.future = [];
        window.dispatchEvent(new Event("mn-structural"));
      }
    }
    if (old && old.row.tab !== tabId && !old.running) {
      this.alternatives.set(k, [old, ...this.alternatives.get(k) ?? []]);
      this.edits.delete(k);
    }
    const draft: Draft = this.edits.get(k) ??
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
    draft.row = {
      ...draft.row,
      value,
      revive: value !== null && field.includes(":") &&
        (!remember && this.saved.get(k)?.value === null || !!draft.row.revive),
    };
    if (this.alternatives.get(k)?.length) draft.error = "Várias edições";
    this.edits.set(k, draft);
    this.confirmed = false;
    this.cache(draft);
    clearTimeout(draft.timer);
    if (!delay) void this.flush(k);
    else draft.timer = window.setTimeout(() => void this.flush(k), delay);
    this.render();
  }
  async flush(k: string) {
    const d = this.edits.get(k);
    if (this.disposed || !d || d.running || d.error) return;
    if (d.storage && d.raw) {
      try {
        if (localStorage.getItem(d.storage) !== d.raw) {
          this.scan();
          this.render();
          return;
        }
      } catch {
        this.cacheFailed = true;
      }
    }
    if (!navigator.onLine) {
      d.error = "Pendente";
      this.render();
      return;
    }
    clearTimeout(d.timer);
    const r = d.row;
    if (r.value === null && !r.version) {
      this.clear(k);
      this.render();
      return;
    }
    d.running = true;
    let rereading = false;
    try {
      const { data, error } = await db!.rpc(
        r.revive ? "restore_card" : "save_sheet",
        {
          p_id: r.character_id,
          p_field: r.field,
          p_value: r.value,
          p_version: r.version,
        },
      ).abortSignal(timeoutSignal(15000));
      if (error?.code === "40001") {
        rereading = true;
        // Keep the write lock until the current version is known. A failed
        // reread must allow retry, never offer to overwrite an unknown value.
        const current = await db!.from("sheet_fields").select("*")
          .eq("character_id", r.character_id).eq("field", r.field)
          .abortSignal(timeoutSignal(10000)).maybeSingle();
        if (current.data) this.merge(current.data);
        const remote = this.saved.get(k);
        d.running = false;
        if (current.error || !current.data || !remote || remote.version <= r.version) {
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
        } else {
          const receipt = Array.isArray(data) ? data[0] : data;
          if (!receipt || receipt.character_id !== r.character_id ||
            receipt.field !== r.field || receipt.version !== r.version + 1) {
            throw Error("Recibo inválido da mesa");
          }
          this.finish(k, d, r, receipt);
        }
      }
    } catch {
      // An exception must not leave the field permanently locked or remove
      // its journal entry. The normal retry still uses the original version.
      if (this.edits.get(k) === d) {
        d.running = false;
        d.error = rereading ? "Falha ao consultar o valor da mesa" : "Falha ao salvar";
      }
    }
    this.render();
  }
  finish(k: string, d: Draft, r: Row, receipt: Row) {
    this.merge(receipt);
    for (const op of [...this.history, ...this.future]) {
      if (
        op.id === r.character_id && op.field === r.field &&
        op.version === r.version
      ) op.version = receipt.version;
    }
    this.lastSync = Date.now();
    if (this.alternatives.get(k)?.length && r !== d.row) {
      d.error = "Várias edições";
      return;
    }
    this.confirmed = true;
    if (r === d.row) this.clear(k);
    else {
      d.row = {
        ...d.row,
        version: receipt.version,
        revive: receipt.value === null && d.row.value !== null,
      };
      this.cache(d);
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
          this.clear(k);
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
        d.row = { ...d.row, version: saved.version, revive: false };
        if (d.row.tab !== tabId) {
          this.removeEntry(d);
          d.storage = undefined;
        }
        this.cache(d);
      }
      d.error = undefined;
      void this.flush(k);
    } else this.clear(k);
    this.render();
  }
}
export function useSheets(uid: string, own: string | null) {
  const [store] = useState(() => new Sheets(uid, own));
  const [, draw] = useReducer((x) => x + 1, 0);
  useEffect(() => {
    store.disposed = false;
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
    let wait = 1000, tick = 0;
    const poll = async () => {
      if (
        !document.hidden && navigator.onLine &&
        (store.failed || Date.now() - store.lastRefresh >= 30000)
      ) await store.refresh();
      wait = store.failed ? Math.min(30000, wait * 2) : 3000;
      if (!store.disposed) tick = window.setTimeout(poll, wait);
    };
    tick = window.setTimeout(poll, wait);
    const storage = (e: StorageEvent) => {
      if (!e.key || store.relevant(e.key)) {
        store.scan();
        draw();
        if (!e.newValue) refresh();
      }
    };
    window.addEventListener("storage", storage);
    window.addEventListener("mn-sync", refresh);
    const warn = (e: BeforeUnloadEvent) => {
      if (store.edits.size || store.inProgress.size) {
        e.preventDefault();
        e.returnValue = true;
      }
    };
    window.addEventListener("beforeunload", warn);
    return () => {
      clearTimeout(tick);
      window.removeEventListener("storage", storage);
      window.removeEventListener("mn-sync", refresh);
      store.disposed = true;
      store.render = () => {};
      window.removeEventListener("beforeunload", warn);
      void db!.removeChannel(channel);
    };
  }, [store]);
  return store;
}
export type Store = ReturnType<typeof useSheets>;
