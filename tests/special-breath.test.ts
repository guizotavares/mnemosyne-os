import test from "node:test";
import assert from "node:assert/strict";
import { normalizeSpecialBreath, toggleSpecialBreath } from "../src/specialBreath.ts";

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
