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
