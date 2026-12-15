import type { EventRow } from "../supabase/functions/mesa/dice.ts";
export function groupRolls(events: EventRow[]) {
  const rolls = new Map<string, Map<number, EventRow>>();
  for (const e of events) {
    const group = rolls.get(e.roll_id) ?? new Map<number, EventRow>();
    if (!group.has(e.version) || group.get(e.version)!.seq < e.seq) {
      group.set(e.version, e);
    }
    rolls.set(e.roll_id, group);
  }
  return Array.from(
    rolls.values(),
    (g) => [...g.values()].sort((a, b) => a.version - b.version),
  ).sort((a, b) => b[0].seq - a[0].seq);
}
