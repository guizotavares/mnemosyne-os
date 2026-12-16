import { useEffect, useState } from "react";
import { attributes } from "./stats";
import type { Store } from "./useSheets";
import type { Member } from "./Team";
import { NAMES, successes } from "../supabase/functions/mesa/engine.ts";
import type { EventRow as Row } from "../supabase/functions/mesa/dice.ts";
import { db } from "./api";
export const skills = attributes.flatMap((group, i) =>
  group.slice(1).map((name, j) => ({ name, key: "stat" + i + (j + 1) }))
);
export type PickRoll = {
  id: string;
  i: number;
  skill: string;
  modifier?: number;
  test?: string;
  name?: string;
  manual?: boolean;
};
export function combination(x: PickRoll, sheets: Store) {
  const fields = sheets.rows(x.id),
    attr = Number(fields["stat" + x.i + "0"] ?? 2),
    score = Number(fields[x.skill] ?? 1);
  const mod = x.modifier ?? 0;
  return {
    total: attr + score + mod,
    label: x.manual ? "Manual" : attributes[x.i][0] + " · " +
      skills.find((s) => s.key === x.skill)?.name +
      (mod ? " " + (mod > 0 ? "+" : "") + mod : ""),
  };
}
export function Picker(
  { value, set, sheets }: {
    value: PickRoll;
    set: (x?: PickRoll) => void;
    sheets: Store;
  },
) {
  const f = sheets.rows(value.id);
  return (
    <section className="skill-choice">
      <div className="sc-row">
        <strong>{value.name || "Teste de perícia"}</strong>
        <button type="button" onClick={() => set()}>Sair do teste</button>
      </div>
      {!value.manual && (
        <div className="action-grid">
          <label>
            Atributo<select
              value={value.i}
              onChange={(e) => set({ ...value, i: Number(e.target.value) })}
            >
              {attributes.map(([name], i) => (
                <option key={name} value={i}>
                  {name} · {Number(f["stat" + i + "0"] ?? 2)}
                </option>
              ))}
            </select>
          </label>
          <label>
            Perícia<select
              value={value.skill}
              onChange={(e) => set({ ...value, skill: e.target.value })}
            >
              {skills.map((s) => (
                <option key={s.key} value={s.key}>
                  {s.name} · {Number(f[s.key] ?? 1)}
                </option>
              ))}
            </select>
          </label>
          <label>
            Modificador<input
              type="number"
              min="-9"
              max="9"
              value={value.modifier ?? 0}
              onChange={(e) =>
                set({
                  ...value,
                  modifier: Math.max(-9, Math.min(9, +e.target.value)),
                })}
            />
          </label>
        </div>
      )}
      <button
        type="button"
        onClick={() => set({ ...value, manual: !value.manual })}
      >
        {value.manual ? "Usar perícia" : "Quantidade manual"}
      </button>
    </section>
  );
}
type Episode = { id: string; number: number; name: string };
export function useFilters(people: Member[], history: boolean) {
  const [filter, set] = useState<Record<string, string>>({}),
    [episodes, list] = useState<Episode[]>([]);
  useEffect(() => {
    if (!history) return;
    let active = true;
    void db!.rpc("session_view").then(({ data }) => {
      if (active && data) list(data.episodes);
    });
    return () => {
      active = false;
    };
  }, [history]);
  useEffect(() => {
    const episode = (e: Event) => set({ episode: (e as CustomEvent).detail });
    window.addEventListener("mn-episode", episode);
    return () => window.removeEventListener("mn-episode", episode);
  }, []);
  function select(k: string, name: string, items: string[][]) {
    return (
      <label>
        {name}
        <select
          value={filter[k] ?? ""}
          onChange={(e) => set({ ...filter, [k]: e.target.value })}
        >
          <option value="">Todos</option>
          {items.map(([id, label]) => (
            <option key={id} value={id}>{label}</option>
          ))}
        </select>
      </label>
    );
  }
  const active = Object.values(filter).some(Boolean);
  function match(steps: Row[]) {
    const e = steps.at(-1)!, r = e.result;
    return (!filter.person ||
      (e.character_id || "director") === filter.person) &&
      (!filter.episode || filter.episode === (e.episode_id || "none")) &&
      (!filter.kind || r.kind === filter.kind) &&
      (!filter.bet ||
        r.kind === "mnemosyne" && String(r.roll.bet) === filter.bet) &&
      (!filter.level ||
        r.kind === "mnemosyne" &&
          successes(r.roll.dice).some((g) => g.level === +filter.level));
  }
  const ui = (
    <details>
      <summary>Filtros{active ? " · ativos" : ""}</summary>
      {select("person", "Personagem", [
        ["director", "Diretor"],
        ...people.map((c) => [c.id, c.name]),
      ])}
      {select("episode", "Episódio", [
        ["none", "Sem episódio"],
        ...episodes.map((e) => [e.id, "#" + e.number + " " + e.name]),
      ])}
      {select("kind", "Tipo", [["mnemosyne", "Mnemosyne"], ["d6", "D6"], [
        "coin",
        "Moeda",
      ], ["roulette", "Roleta da Morte"]])}
      {select("bet", "Aposta", [["true", "Com aposta"], [
        "false",
        "Sem aposta",
      ]])}
      {select(
        "level",
        "Sucesso",
        Object.entries(NAMES).map(([i, [label]]) => [i, label]),
      )}
      <button type="button" onClick={() => set({})}>Limpar</button>
    </details>
  );
  return { active, match, ui };
}
