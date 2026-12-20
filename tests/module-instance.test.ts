import test from "node:test";
import assert from "node:assert/strict";
import { instance, moduleContent, modelDraft } from "../src/moduleInstance.ts";
import type { Module } from "../src/Scenes";

const enemy: Module = {
  id: "original", kind: "enemy", name: "Inimigo", hidden: [], visible: true,
  allow: { breath: ["player"] }, capacity: 5, specialBreath: [2, 4],
  initial: { breath: 3, status: "" },
  abilities: [{ name: "Ataque", effect: "Efeito", cost: 3 }],
};

test("new enemies and reusable templates start with zero lost breath", () => {
  const copy = instance(enemy);
  assert.equal(copy.initial.breath, 0);
  assert.equal(copy.initial.status, "");
  assert.equal(copy.capacity, 5);
  assert.deepEqual(copy.specialBreath, [2, 4]);
  assert.deepEqual(copy.abilities, enemy.abilities);
  assert.deepEqual(copy.allow, {});
  assert.notEqual(copy.id, enemy.id);
  assert.equal(enemy.initial.breath, 3);
});

test("explicit current-values duplication keeps lost breath and configuration", () => {
  const copy = instance(enemy, "current");
  assert.equal(copy.initial.breath, 3);
  assert.equal(copy.capacity, 5);
  assert.deepEqual(copy.specialBreath, [2, 4]);
  assert.deepEqual(copy.abilities, enemy.abilities);
  copy.initial.breath = 1;
  copy.specialBreath!.push(5);
  copy.abilities![0].cost = 1;
  assert.equal(enemy.initial.breath, 3);
  assert.deepEqual(enemy.specialBreath, [2, 4]);
  assert.equal(enemy.abilities![0].cost, 3);
});

test("legacy enemy with no special boxes survives both copy modes", () => {
  const legacy = { ...enemy, specialBreath: undefined };
  assert.equal(instance(legacy).initial.breath, 0);
  assert.equal(instance(legacy, "current").initial.breath, 3);
  assert.equal(instance(legacy).specialBreath, undefined);
  assert.equal(moduleContent({ ...legacy, notes: "retired" }).initial.breath, 3);
  assert.equal("notes" in moduleContent({ ...legacy, notes: "retired" }), false);
});


test("editing a model preserves template identity and never mutates saved or used copies", () => {
  const template = { ...enemy, fragment: "ability" as const };
  const used = instance(template);
  const draft = modelDraft(template);
  assert.equal(draft.id, template.id);
  assert.equal(draft.fragment, template.fragment);
  assert.equal(draft.initial.breath, 0);
  draft.abilities![0].cost = 1;
  draft.specialBreath!.push(5);
  assert.equal(template.abilities![0].cost, 3);
  assert.equal(used.abilities![0].cost, 3);
  assert.deepEqual(used.specialBreath, [2, 4]);
  assert.equal(instance(draft).abilities![0].cost, 1);
});
