import { test } from "node:test";
import assert from "node:assert/strict";
import { resolve, valid } from "../supabase/functions/mesa/dice.ts";
test("Limites, resultados e parâmetros", () => {
  const p = { step: "roulette", count: 2, expected: 0 };
  for (const face of [2, 3] as const) {
    assert.deepEqual(resolve(p, null, () => face), {
      kind: "roulette",
      face,
      count: 2,
      failed: face === 2,
    });
  }
  assert.deepEqual(resolve({ ...p, count: 6 }, null, () => assert.fail()), {
    kind: "roulette",
    count: 6,
    face: null,
    failed: true,
  });
  assert.equal(valid({ ...p, face: 2 }), false);
  assert.equal(valid({ ...p, count: 7 }), false);
  assert.deepEqual(resolve({ ...p, step: "d6" }, null, () => 6), {
    kind: "d6",
    dice: [6, 6],
    sum: 12,
  });
});
