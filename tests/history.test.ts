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
