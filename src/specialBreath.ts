// Special boxes are one-based positions, independent of the amount of lost breath.
export function normalizeSpecialBreath(value: unknown, capacity: number | undefined): number[] {
  if (!Number.isSafeInteger(capacity) || capacity! < 1 || !Array.isArray(value)) return [];
  return [...new Set(value.filter((n): n is number => Number.isSafeInteger(n) && n >= 1 && n <= capacity!))].sort((a, b) => a - b);
}

export function toggleSpecialBreath(value: unknown, capacity: number, position: number): number[] {
  const current = normalizeSpecialBreath(value, capacity);
  return normalizeSpecialBreath(current.includes(position) ? current.filter(n => n !== position) : [...current, position], capacity);
}
