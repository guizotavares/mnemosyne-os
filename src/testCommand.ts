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

// Only consume whole tokens. A narrative title must survive an unknown combination.
export function parseCommand(input: string) {
  const text = input.trim();
  const suffix = /(?:^|\s)(?:dificuldade\s*:?\s*)?(\d+)\s*([\p{L}]+)$/iu.exec(text);
  const difficulty = suffix && shortcuts.get(suffix[1] + normalize(suffix[2])) || "";
  const title = difficulty ? text.slice(0, suffix!.index).trim() : text;
  const parts = normalize(title).split(/\s*\+\s*/);
  const index = attributes.findIndex(([name]) => normalize(name) === parts[0]);
  const match = skills.find(s => normalize(s.name) === parts.at(-1));
  const pair = parts.length === 2 && index >= 0 && !!match;
  const single = parts.length === 1;
  const attr = (single || pair) && index >= 0 ? String(index) : "";
  const skill = single || pair ? match?.key ?? "" : "";
  return { name: attr || skill ? "" : title, attr, skill, difficulty, unmatched: !single && !pair };
}
