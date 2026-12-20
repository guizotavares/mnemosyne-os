import test from "node:test";
import assert from "node:assert/strict";
import { abilityTemplate, abilityModelChoices, normalizeActionCost } from "../src/enemyAbilities.ts";
import type { Module } from "../src/Scenes";

const fragment: Module = {
  id: "model", kind: "enemy", fragment: "ability", name: "Modelo",
  visible: false, hidden: [], allow: {}, capacity: 1, initial: { breath: 0 },
  color: "#ff5268",
  abilities: [
    { name: "Vantagem", effect: "<p>Texto</p>", icon: "shield" },
    { name: "Ação", effect: "<p>Ação</p>", color: "#ffc247", icon: "zap", cost: 3 },
    { name: "Gratuita", effect: "Teste", cost: 0 },
  ],
};

test("ability models filter advantages and actions, including zero-cost actions", () => {
  assert.deepEqual(abilityModelChoices(fragment, false).map(a => a.name), ["Vantagem"]);
  assert.deepEqual(abilityModelChoices(fragment, true).map(a => a.name), ["Ação", "Gratuita"]);
  assert.deepEqual(abilityModelChoices({ ...fragment, fragment: undefined }, true), []);
  assert.deepEqual(abilityModelChoices({ ...fragment, kind: "npc" }, false), []);
});

test("a chosen ability is independent of the model and other enemies", () => {
  const [copy] = abilityModelChoices(fragment, true);
  const [other] = abilityModelChoices(fragment, true);
  assert.deepEqual(copy, fragment.abilities![1]);
  copy.name = "Alterada";
  copy.cost = 1;
  assert.equal(other.cost, 3);
  assert.equal(fragment.abilities![1].name, "Ação");
  assert.equal(fragment.abilities![1].cost, 3);
  const [advantage] = abilityModelChoices(fragment, false);
  assert.equal(advantage.color, fragment.color);
  assert.equal(advantage.icon, "shield");
  assert.equal(advantage.cost, undefined);
  assert.equal("capacity" in advantage, false);
});

test("legacy fragments, empty templates and old action costs are safe", () => {
  assert.deepEqual(abilityModelChoices({ ...fragment, abilities: [] }, true), []);
  assert.deepEqual(abilityModelChoices({ ...fragment, abilities: undefined, ability: "Legado" }, true),
    [{ name: "Modelo", effect: "Legado", cost: 1 }]);
  assert.equal(abilityModelChoices({ ...fragment, abilities: [{ name: "", effect: "A", cost: 6 }] }, true)[0].cost, 3);
  assert.equal(normalizeActionCost(-1), 0);
  assert.equal(normalizeActionCost(NaN), 0);
});

test("modelos de ação preservam custo zero, ícone e efeito sem herdar permissões ou alterar o original", () => {
  const entry = { name: "Pulso", effect: "Travar", icon: "gi123", cost: 0 };
  const model = abilityTemplate(entry, "#55dbc9");
  assert.equal(model.fragment, "ability");
  assert.equal(model.color, "#ffc247");
  assert.deepEqual(model.allow, {});
  assert.deepEqual(abilityModelChoices(model, false), []);
  const [action] = abilityModelChoices(model, true);
  assert.deepEqual(action, entry);
  action.cost = 2;
  assert.equal(model.abilities![0].cost, 0);
  assert.notEqual(model.abilities![0], entry);
  assert.equal(abilityModelChoices(abilityTemplate({name:"Fuga",effect:""}), false)[0].name, "Fuga");
});
