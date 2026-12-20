import type { Module } from "./Scenes";

export type EnemyAbility = { name: string; effect: string; color?: string; icon?: string; cost?: number };
export type AbilityOwner = { abilities?: EnemyAbility[]; color?: string; ability?: string };

// Preserve the existing library format, without copying the source module or its permissions.
export function abilityTemplate(entry: EnemyAbility, parentColor?: string): Module {
  const special = entry.cost !== undefined;
  const name = entry.name.trim() || (special ? "Ação especial" : "Vantagem");
  return {
    id: crypto.randomUUID(), kind: "enemy", fragment: "ability", name, icon: entry.icon,
    color: entry.color ?? (special ? "#ffc247" : parentColor), capacity: 1,
    visible: true, hidden: [], allow: {}, initial: { breath: 0, status: "" },
    abilities: [{ ...entry, name, ...(special ? { cost: normalizeActionCost(entry.cost!) } : {}) }],
  };
}

export const ACTION_COST_MAX = 3;
export function normalizeActionCost(cost: number) {
  return Number.isFinite(cost) ? Math.max(0, Math.min(ACTION_COST_MAX, Math.trunc(cost))) : 0;
}

// A library fragment is a template, not a second enemy instance.
// Return independent entries; never import the carrier's mechanical state.
export function abilityModelChoices(item: Module, special: boolean): EnemyAbility[] {
  if (item.kind !== "enemy" || item.fragment !== "ability") return [];
  const abilities: EnemyAbility[] = item.abilities?.length ? item.abilities
    : item.ability ? [{ name: item.name, effect: item.ability, cost: 1 }] : [];
  return abilities.filter(a => (a.cost !== undefined) === special).map(a => ({
    ...a,
    name: a.name || item.name,
    ...(special ? { cost: normalizeActionCost(a.cost ?? 0) } : { color: a.color ?? item.color }),
  }));
}
