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

export type CollectiveEntry = { id: string; event: EventRow | null; completed: boolean; deadline?: string; previous?: string[] | null };
export type CollectiveRecord = {
  id: string; name: string; description?: string; episode_id?: string | null;
  suggestion?: { attr?: string; skill?: string; difficulty?: string };
  started: string; ended?: string | null; cancelled: boolean; entries: CollectiveEntry[];
};
export type HistoryItem =
  | { kind: "roll"; steps: EventRow[] }
  | { kind: "collective"; test: CollectiveRecord; entries: CollectiveEntry[] };

/** Merge only ended tests. A focused roll always remains inspectable individually. */
export function historyItems(
  groups: EventRow[][],
  tests: CollectiveRecord[],
  filter: Record<string, string>,
  match: (steps: EventRow[]) => boolean,
  more: boolean,
): HistoryItem[] {
  if (filter.roll) return groups.map(steps => ({ kind: "roll", steps }));
  const roots = new Map(groups.map(steps => [steps[0].roll_id, steps]));
  const covered = new Set<string>();
  const items: HistoryItem[] = [];
  const oldest = groups.length ? Date.parse(groups.at(-1)![0].at) : -Infinity;
  for (const test of tests) {
    if (!test.ended || (more && Date.parse(test.ended) < oldest && !filter.collective)) continue;
    // Replaced attempts are reachable from the record, never scored twice.
    for (const entry of test.entries) for (const id of entry.previous ?? []) covered.add(id);
    const entries = test.entries.map(entry => {
      const latest = entry.event && roots.get(entry.event.roll_id)?.at(-1);
      return latest && latest.seq > entry.event!.seq ? { ...entry, event: latest } : entry;
    }).filter(entry => {
      if (entry.event) return match([entry.event]);
      return (!filter.person || entry.id === filter.person) &&
        (!filter.episode || filter.episode === (test.episode_id || "none")) &&
        !filter.kind && !filter.bet && !filter.level;
    });
    if (!entries.length) continue;
    for (const entry of entries) if (entry.event) covered.add(entry.event.roll_id);
    items.push({ kind: "collective", test, entries });
  }
  for (const steps of groups) {
    if (!filter.collective && !covered.has(steps[0].roll_id)) items.push({ kind: "roll", steps });
  }
  const timestamp = (i: HistoryItem) => Date.parse(i.kind === "collective" ? i.test.ended! : i.steps[0].at);
  return items.sort((a, b) => timestamp(b) - timestamp(a));
}
