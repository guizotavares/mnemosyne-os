import test from "node:test";
import assert from "node:assert/strict";
import { enemyBreathPage, minimumEnemyBreath, normalizeSpecialBreath, toggleSpecialBreath } from "../src/specialBreath.ts";

test("legacy enemies have no special boxes", () => {
  assert.deepEqual(normalizeSpecialBreath(undefined, 5), []);
  assert.deepEqual(normalizeSpecialBreath(null, 5), []);
  assert.deepEqual(normalizeSpecialBreath({}, 5), []);
});
test("positions are unique, ordered, integer and within capacity", () => {
  assert.deepEqual(normalizeSpecialBreath([5, 2, 2, 0, -1, 6, 1.5, "3", null, 1], 5), [1, 2, 5]);
  assert.deepEqual(normalizeSpecialBreath([1, 2, 5], 2), [1, 2]);
  assert.deepEqual(normalizeSpecialBreath([1], NaN), []);
  assert.deepEqual(normalizeSpecialBreath([1], 1.5), []);
});
test("toggle changes only the selected position, including large tracks", () => {
  const original = [2, 4];
  assert.deepEqual(toggleSpecialBreath(original, 5, 3), [2, 3, 4]);
  assert.deepEqual(toggleSpecialBreath(original, 5, 2), [4]);
  assert.deepEqual(toggleSpecialBreath(original, 5, 9), [2, 4]);
  assert.deepEqual(toggleSpecialBreath([37], 50, 50), [37, 50]);
  assert.deepEqual(original, [2, 4]);
});
test("capacity cannot be reduced below stored or live damage", () => {
  assert.equal(minimumEnemyBreath(0), 1);
  assert.equal(minimumEnemyBreath(4, 2), 4);
  assert.equal(minimumEnemyBreath(2, 7), 7);
  assert.equal(minimumEnemyBreath(NaN, 0), 1);
});
test("large tracks use bounded pages and retain one-based positions", () => {
  assert.deepEqual(enemyBreathPage(5, 1), { page: 1, pages: 1, start: 1, end: 5 });
  assert.deepEqual(enemyBreathPage(40, 2), { page: 2, pages: 2, start: 37, end: 40 });
  assert.deepEqual(enemyBreathPage(36, 2), { page: 1, pages: 1, start: 1, end: 36 });
  assert.equal(enemyBreathPage(2147483647, 999999999).end, 2147483647);
});
