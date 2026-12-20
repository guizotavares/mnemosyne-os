// Special boxes are one-based positions, independent of the amount of lost breath.
export function normalizeSpecialBreath(value: unknown, capacity: number | undefined): number[] {
  if (!Number.isSafeInteger(capacity) || capacity! < 1 || !Array.isArray(value)) return [];
  return [...new Set(value.filter((n): n is number => Number.isSafeInteger(n) && n >= 1 && n <= capacity!))].sort((a, b) => a - b);
}

export function toggleSpecialBreath(value: unknown, capacity: number, position: number): number[] {
  const current = normalizeSpecialBreath(value, capacity);
  return normalizeSpecialBreath(current.includes(position) ? current.filter(n => n !== position) : [...current, position], capacity);
}

export const DEFAULT_ENEMY_BREATH = 5;
const BREATH_PAGE_SIZE = 36;

// A capacity adjustment is configuration, not healing or damage.
export function minimumEnemyBreath(initialLoss: number, liveLoss = 0): number {
  return Math.max(1, ...[initialLoss, liveLoss].filter(n => Number.isSafeInteger(n) && n >= 0));
}

// Keep large legacy tracks editable without allocating every possible box.
export function enemyBreathPage(capacity: number, requestedPage: number) {
  const pages = Math.max(1, Math.ceil(capacity / BREATH_PAGE_SIZE));
  const page = Math.max(1, Math.min(pages, requestedPage));
  return { page, pages, start: (page - 1) * BREATH_PAGE_SIZE + 1, end: Math.min(capacity, page * BREATH_PAGE_SIZE) };
}
