import test from "node:test";
import assert from "node:assert/strict";
import { reconcile } from "../src/queue.ts";
const id = crypto.randomUUID();
const row = (value: number) =>
  JSON.stringify({
    character_id: id,
    field: "adrenaline",
    value,
    version: 2,
    created_at: "2026-01-01",
  });
test("Reconcilia todas as abas sem depender da ordem do armazenamento", () => {
  const items: [string, string][] = [["b", row(3)], ["a", row(5)], ["c", "{"], [
    "d",
    row(1.5),
  ]];
  for (const data of [items, [...items].reverse()]) {
    const { groups, bad } = reconcile(data, id);
    assert.deepEqual(groups.get(id + "/adrenaline")?.map((d) => d.row.value), [
      5,
      3,
    ]);
    assert.equal(bad.size, 2);
  }
  assert.equal(reconcile(items, crypto.randomUUID()).groups.size, 0);
});
