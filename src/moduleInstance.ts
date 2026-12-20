import type { Module } from "./Scenes";
import { cloneGraph, type Graph } from "./networkModel.ts";

// Older drafts and templates can still contain the retired module-level note.
export function moduleContent({ notes: _legacy, ...content }: Module & { notes?: string }): Module {
  return content;
}

// Only an explicit live-progress copy retains enemy damage; templates start fresh.
export function instance(m: Module, mode: "fresh" | "current" = "fresh") {
  const copy: Module = {
    ...structuredClone(moduleContent(m)),
    id: crypto.randomUUID(),
    allow: {},
    owner: undefined,
    ref: undefined,
    ...(m.kind === "net" ? cloneGraph(m as Graph) : {}),
    ...(m.kind === "enemy" && mode === "fresh" ? { initial: { ...m.initial, breath: 0 } } : {}),
  };
  return copy;
}


// Editing a template retains its identity, unlike inserting a fresh instance.
export function modelDraft(m: Module): Module {
  const copy = structuredClone(m);
  if (copy.kind === "enemy") copy.initial = { ...copy.initial, breath: 0 };
  return copy;
}

// Palette defaults match the scene category tokens; counters retain their configured default.
export const moduleDefaultColor: Record<Module["kind"], string> = {
  enemy: "#ff5268", hack: "#40dfff", chase: "#579bff", npc: "#ff8a38",
  companion: "#50e879", counter: "#55dbc9", objective: "#ffc247",
  text: "#8582ff", image: "#ff5bd1", net: "#b49aef",
};
