import { test } from "node:test";
import assert from "node:assert/strict";
import { groupRolls } from "../src/rollHistory.ts";
import type { EventRow } from "../supabase/functions/mesa/dice.ts";
test("Registros fora de ordem preservam criação, versões e identidade da jogada", () => {
  const e = (
    roll_id: string,
    version: number,
    seq: number,
  ) => ({ roll_id, version, seq } as EventRow);
  const events = [e("a", 2, 50), e("b", 1, 10), e("a", 1, 1), e("a", 2, 50)];
  assert.deepEqual(groupRolls(events).map((group) => group.map((r) => r.seq)), [
    [10],
    [1, 50],
  ]);
});

import { historyItems, type CollectiveRecord } from "../src/rollHistory.ts";
test("Histórico agrupa somente coletivos encerrados e preserva acesso à rolagem individual", () => {
  const row = (roll_id: string, seq: number, at: string) => ({ roll_id, seq, at, version: 1, test_id: "t" } as EventRow);
  const a = row("a", 1, "2026-12-20T10:00:00Z"), b = row("b", 2, "2026-12-20T10:10:00Z");
  const record: CollectiveRecord = { id: "t", name: "Coletivo", started: a.at, ended: "2026-12-20T10:05:00Z", cancelled: false, entries: [{ id: "p", event: a, completed: true }] };
  const all = historyItems([[b], [a]], [record], {}, () => true, false);
  assert.deepEqual(all.map(i => i.kind), ["roll", "collective"]);
  assert.equal(historyItems([[a]], [record], { roll: "a" }, () => true, false)[0].kind, "roll");
  assert.equal(historyItems([[a]], [{ ...record, ended: null }], {}, () => true, false)[0].kind, "roll");
  assert.equal(historyItems([[a]], [record], {}, () => false, false)[0].kind, "roll");
  assert.equal(historyItems([[a]], [record], { collective: "true" }, () => true, false).length, 1);
  const empty: CollectiveRecord = { ...record, entries: [{ id: "p", event: null, completed: false }] };
  assert.equal(historyItems([], [empty], {}, () => true, false)[0].kind, "collective");
  assert.equal(historyItems([], [empty], { kind: "d6" }, () => true, false).length, 0);
});
