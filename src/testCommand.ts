import { NAMES } from "../supabase/functions/mesa/engine.ts";
import { attributes, skills } from "./rollCatalog.ts";

const normalize = (s: string) => s.normalize("NFD").replace(/\p{M}/gu, "")
  .toLowerCase().trim().replace(/\s+/g, " ");

const shortcuts = new Map<string, string>();
export const difficulties = Object.entries(NAMES).flatMap(([level, names]) =>
  Array.from({ length: Math.floor(9 / +level) }, (_, i) => {
    const label = (i + 1) + " " + names[i ? 1 : 0];
    for (const term of [names[0][0], ...names]) shortcuts.set((i + 1) + normalize(term), label);
    return label;
  })
);

// Exact names win, then unique prefixes, then conservative typo matching.
function distance(a: string, b: string) {
  const d = Array.from({ length: a.length + 1 }, (_, i) =>
    Array.from({ length: b.length + 1 }, (_, j) => i === 0 ? j : j === 0 ? i : 0));
  for (let i = 1; i <= a.length; i++) for (let j = 1; j <= b.length; j++) {
    d[i][j] = Math.min(d[i-1][j]+1, d[i][j-1]+1, d[i-1][j-1]+Number(a[i-1] !== b[j-1]));
    if (i > 1 && j > 1 && a[i-1] === b[j-2] && a[i-2] === b[j-1])
      d[i][j] = Math.min(d[i][j], d[i-2][j-2]+1);
  }
  return d[a.length][b.length];
}
function resolve<T>(term: string, options: T[], name: (v: T) => string): T | undefined {
  const exact = options.find(v => normalize(name(v)) === term);
  if (exact) return exact;
  if (term.length < 3) return;
  const prefixes = options.filter(v => normalize(name(v)).startsWith(term));
  if (prefixes.length) return prefixes.length === 1 ? prefixes[0] : undefined;
  if (term.length < 4) return;
  const ranked = options.map(v => ({ v, score: distance(term, normalize(name(v))) }))
    .sort((a,b) => a.score-b.score);
  const best = ranked[0];
  if (best && best.score <= (term.length >= 7 ? 2 : 1) && best.score < (ranked[1]?.score ?? Infinity))
    return best.v;
}

// Only consume whole tokens. A narrative title must survive an unknown combination.
export function parseCommand(input: string) {
  const text = input.trim();
  const suffix = /(?:^|\s)(?:dificuldade\s*:?\s*)?(\d+)\s*([\p{L}]+)$/iu.exec(text);
  const difficulty = suffix && shortcuts.get(suffix[1] + normalize(suffix[2])) || "";
  const title = difficulty ? text.slice(0, suffix!.index).trim() : text;
  const parts = normalize(title).split(/\s*\+\s*/);
  const attribute = resolve(parts[0], attributes, a => a[0]);
  const index = attribute ? attributes.indexOf(attribute) : -1;
  const match = resolve(parts.at(-1) ?? "", skills, s => s.name);
  const pair = parts.length === 2 && index >= 0 && !!match;
  const single = parts.length === 1;
  const attr = (single || pair) && index >= 0 ? String(index) : "";
  const skill = single || pair ? match?.key ?? "" : "";
  return { name: attr || skill ? "" : title, attr, skill, difficulty, unmatched: !single && !pair };
}
