import type { Module } from "./Scenes";

export type EnemyAbility = NonNullable<Module["abilities"]>[number];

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
