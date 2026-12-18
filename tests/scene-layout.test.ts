import { test } from "node:test";
import assert from "node:assert/strict";
import { cardSpan, familySpan, moveId, orderedIds, resolveLayout, updateGroup } from "../src/sceneLayout.ts";

const groups = [
  { kind: "enemy", ids: ["a", "b", "c"], wide: false },
  { kind: "counter", ids: ["d"], wide: false },
  { kind: "hack", ids: ["e", "f"], wide: true },
];

test("layout order is stable, deduplicated and reconciles only available identifiers", () => {
  assert.deepEqual(orderedIds(["a", "b", "c", "d"], ["b", "b", "gone", "a"]), ["b", "a", "c", "d"]);
  assert.deepEqual(moveId(["a", "b", "c"], "a", "c"), ["b", "c", "a"]);
  assert.deepEqual(moveId(["a", "b", "c"], "c", "a"), ["c", "a", "b"]);
  assert.deepEqual(moveId(["a", "b"], "a", "other"), ["a", "b"]);
});

test("reorder is immutable; added and removed cards reconcile without disturbing existing order", () => {
  const initial = resolveLayout(groups);
  const customized = updateGroup(initial, "enemy", { order: ["c", "b", "a"], widths: { a: 1, b: 2, c: 1 } });
  const next = resolveLayout([{ ...groups[0], ids: ["a", "c", "new"] }, groups[1], groups[2]], customized);
  assert.deepEqual(initial.groups.enemy.order, ["a", "b", "c"]);
  assert.deepEqual(next.groups.enemy.order, ["c", "a", "new"]);
  assert.deepEqual(next.groups.enemy.widths, { a: 1, c: 1, new: 1 });
  assert.deepEqual(next.order, initial.order);
});

test("column changes clamp displayed spans without losing preferred widths", () => {
  const initial = resolveLayout(groups);
  const wide = { ...updateGroup(initial, "enemy", { span: 3, widths: { a: 3, b: 1, c: 1 } }), columns: 3 as const };
  assert.equal(familySpan(wide, groups[0]), 3);
  assert.equal(cardSpan(wide, groups[0], "a"), 3);
  const narrow = { ...wide, columns: 1 as const };
  assert.equal(familySpan(narrow, groups[0]), 1);
  assert.equal(cardSpan(narrow, groups[0], "a"), 1);
  assert.equal(cardSpan({ ...narrow, columns: 3 }, groups[0], "a"), 3);
  assert.equal(familySpan(wide, groups[2]), 3);
  assert.equal(cardSpan(wide, groups[2], "e"), 1);
});

test("single cards fill the width of their family", () => {
  const initial = resolveLayout(groups);
  const wide = updateGroup(initial, "counter", { span: 2 });
  assert.equal(cardSpan(wide, groups[1], "d"), 2);
});
