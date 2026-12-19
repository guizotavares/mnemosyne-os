import {
  type Face,
  lose,
  reroll,
  type Roll,
  start,
  uniformD6,
} from "./engine.ts";
import { flipCoin } from "./random.ts";
export type Params = {
  step: string;
  expected: number;
  roll?: string;
  count?: number;
  bet?: boolean;
  face?: Face;
};
export type Result =
  | { kind: "mnemosyne"; roll: Roll }
  | { kind: "d6"; dice: Face[]; sum: number }
  | { kind: "coin"; side: "cara" | "coroa" }
  | { kind: "roulette"; count: number; face: Face | null; failed: boolean };
export type EventRow = {
  test_id?: string;
  episode_id?: string;
  character_id?: string;
  skill_label?: string;
  seq: number;
  id: string;
  actor: string;
  author: string;
  roll_id: string;
  version: number;
  step: string;
  result: Result;
  at: string;
  duration: number;
};
export function uuid(s: unknown) {
  return typeof s === "string" &&
    /^[a-f0-9]{8}(-[a-f0-9]{4}){3}-[a-f0-9]{12}$/.test(s);
}
export function valid(p: Params) {
  if (
    !p || typeof p.step !== "string" || !Number.isSafeInteger(p.expected) ||
    p.expected < 0
  ) return false;
  const keys = (...more: string[]) =>
    Object.keys(p).every((k) => ["step", "expected", ...more].includes(k));
  const range = (n: number | undefined, min: number, max: number) =>
    typeof n === "number" && Number.isInteger(n) && n >= min && n <= max;
  switch (p.step) {
    case "coin":
      return keys();
    case "mnemosyne":
      return keys("count", "bet") && typeof p.bet === "boolean" &&
        range(p.count, 2, 9);
    case "d6":
      return keys("count") && range(p.count, 1, 9);
    case "roulette":
      return keys("count") && range(p.count, 0, 6);
    case "lose":
      return keys("roll", "face") && uuid(p.roll) && range(p.face, 1, 6);
    default:
      return ["reroll", "free", "allin"].includes(p.step) && keys("roll") &&
        uuid(p.roll);
  }
}
export function resolve(
  p: Params,
  head: Result | null,
  random = uniformD6,
): Result {
  if (!valid(p)) throw Error("Comando inválido");
  const count = p.count!;
  switch (p.step) {
    case "mnemosyne":
      return { kind: "mnemosyne", roll: start(count, p.bet!, random) };
    case "d6": {
      const dice = Array.from({ length: count }, () => random());
      return { kind: "d6", dice, sum: dice.reduce<number>((s, f) => s + f, 0) };
    }
    case "coin":
      return { kind: "coin", side: flipCoin() };
    case "roulette": {
      const face = count === 6 ? null : random();
      return {
        kind: "roulette",
        count,
        face,
        failed: face === null || face <= count,
      };
    }
    case "lose":
    case "reroll":
    case "free":
    case "allin":
      if (head?.kind === "mnemosyne") {
        return {
          kind: "mnemosyne",
          roll: p.step === "lose"
            ? lose(head.roll, p.face!)
            : reroll(head.roll, p.step, random),
        };
      }
  }
  throw Error("Etapa inválida");
}
