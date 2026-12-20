import { Select } from "./ui/Select";
import { useEffect, useState } from "react";
import { attributes } from "./stats";
import type { Store } from "./useSheets";
import type { Member } from "./Team";
import { NAMES, successes } from "../supabase/functions/mesa/engine.ts";
import type { EventRow as Row } from "../supabase/functions/mesa/dice.ts";
import { persist, read } from "./local";
import { db } from "./api";
import type { CollectiveRecord } from "./rollHistory";
export const skills = attributes.flatMap((group, i) =>
  group.slice(1).map((name, j) => ({ name, key: "stat" + i + (j + 1) }))
);
export type PickRoll = {
  id: string;
  i: number;
  skill: string;
  modifier?: number;
  test?: string;
  replaces?: string;
  name?: string;
  manual?: boolean;
};
export function testTitle(test: CollectiveRecord) {
  const { attr, skill, difficulty } = test.suggestion ?? {};
  return [test.name, attr && attributes[+attr]?.[0], skills.find(s => s.key === skill)?.name, difficulty]
    .filter(Boolean).join(" · ");
}
export type Invitation = { test: CollectiveRecord; deadline: number; pick: PickRoll; event: Row | null };
export function invitation(test: CollectiveRecord, own: string | null, offset: number): Invitation | undefined {
  const entry = test.entries.find(e => e.id === own);
  if (!entry || entry.completed || test.ended) return;
  const { attr, skill } = test.suggestion ?? {};
  return {
    test, event: entry.event, deadline: Date.parse(entry.deadline ?? "") - offset,
    pick: {
      id: entry.id, test: test.id, name: testTitle(test), replaces: entry.event?.roll_id,
      i: Number(attr || skill?.[4] || 0), skill: skill || "stat01", manual: !!entry.event || !skill,
    },
  };
}
export function Countdown({ until }: { until: number }) {
  const [, tick] = useState(Date.now);
  const remaining = Math.max(0, Math.ceil((until - Date.now()) / 1000));
  useEffect(() => {
    if (!Number.isFinite(until) || until <= Date.now()) return;
    const timer = window.setInterval(() => {
      tick(Date.now());
      if (Date.now() >= until) clearInterval(timer);
    }, 1000);
    return () => clearInterval(timer);
  }, [until]);
  return Number.isFinite(remaining)
    ? <span role="timer" className="test-clock" data-urgent={remaining <= 5}>{remaining} s</span> : null;
}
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
            Atributo<Select
              value={value.i}
              onChange={(e) => set({ ...value, i: Number(e.target.value) })}
            >
              {attributes.map(([name], i) => (
                <option key={name} value={i}>
                  {name} · {Number(f["stat" + i + "0"] ?? 2)}
                </option>
              ))}
            </Select>
          </label>
          <label>
            Perícia<Select
              value={value.skill}
              onChange={(e) => set({ ...value, skill: e.target.value })}
            >
              {skills.map((s) => (
                <option key={s.key} value={s.key}>
                  {s.name} · {Number(f[s.key] ?? 1)}
                </option>
              ))}
            </Select>
          </label>
          <label>
            Modificador<input
              type="number"
              onBlur={(e) => {
                e.target.value = String(value.modifier ?? 0);
              }}
              min="-9"
              max="9"
              defaultValue={value.modifier ?? 0}
              onChange={(e) =>
                set({
                  ...value,
                  modifier: Math.max(
                    -9,
                    Math.min(9, Math.trunc(+e.target.value)),
                  ),
                })}
            />
          </label>
        </div>
      )}
      <button type="button" onClick={() => set({ ...value, manual: !value.manual })}>
        {value.manual ? "Usar perícia" : "Quantidade manual"}
      </button>
    </section>
  );
}
type Episode = { id: string; number: number; name: string };
export function useFilters(people: Member[], history: boolean, scope: string) {
  const key = "mn.filters." + scope;
  const [filter, set] = useState<Record<string, string>>(() =>
      read(key, {}) || {}
    ),
    [focusRoll, focus] = useState(""),
    [episodes, list] = useState<Episode[]>([]),
    [collectives, setCollectives] = useState<CollectiveRecord[]>([]),
    [sessionsFailed, setSessionsFailed] = useState(false);
  useEffect(() => {
    persist(key, filter);
  }, [key, filter]);
  useEffect(() => {
    if (!history) {
      focus("");
      return;
    }
    let active = true, generation = 0;
    async function load() {
      const n = ++generation;
      try {
        const { data, error } = await db!.rpc("session_view", { p_archive: true })
          .abortSignal(AbortSignal.timeout(20000));
        if (!active || n !== generation) return;
        if (error || !Array.isArray(data?.episodes) || !Array.isArray(data?.tests)) throw Error();
        setSessionsFailed(false);
        list(data.episodes);
        setCollectives(data.tests.filter((t: CollectiveRecord) => !!t.ended));
        set((f) => {
          const person = f.person && f.person !== "director" && people.length &&
            !people.some((p) => p.id === f.person);
          const episode = f.episode && f.episode !== "none" &&
            !data.episodes.some((e: Episode) => e.id === f.episode);
          return person || episode ? { ...f, person: person ? "" : f.person, episode: episode ? "" : f.episode } : f;
        });
      } catch {
        if (active && n === generation) setSessionsFailed(true);
      }
    }
    void load();
    window.addEventListener("mn-session-updated", load);
    return () => {
      active = false;
      window.removeEventListener("mn-session-updated", load);
    };
  }, [history]);
  useEffect(() => {
    const episode = (e: Event) => set({ episode: (e as CustomEvent).detail });
    const showRoll = (e: Event) => focus((e as CustomEvent<string>).detail);
    const collective = () => { focus(""); set({ collective: "true" }); };
    window.addEventListener("mn-episode", episode);
    window.addEventListener("mn-show-roll", showRoll);
    window.addEventListener("mn-collective-history", collective);
    return () => {
      window.removeEventListener("mn-episode", episode);
      window.removeEventListener("mn-show-roll", showRoll);
      window.removeEventListener("mn-collective-history", collective);
    };
  }, []);
  function select(k: string, name: string, items: string[][]) {
    return (
      <label>
        {name}
        <Select
          value={filter[k] ?? ""}
          onChange={(e) => set({ ...filter, [k]: e.target.value })}
        >
          <option value="">Todos</option>
          {items.map(([id, label]) => (
            <option key={id} value={id}>{label}</option>
          ))}
        </Select>
      </label>
    );
  }
  const active = !!focusRoll || Object.values(filter).some(Boolean);
  function match(steps: Row[]) {
    const e = steps.at(-1)!, r = e.result;
    if (focusRoll) return e.roll_id === focusRoll;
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
  const ui = focusRoll
    ? (
      <button type="button" onClick={() => focus("")}>
        Voltar ao histórico
      </button>
    )
    : (
      <details className="history-filter">
        <summary
          className="filter-toggle"
          aria-label="Filtros de rolagem"
          title="Filtros de rolagem"
        >
          <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M3 4h18l-7 8v7l-4 2v-9z"/></svg>{active && <span className="filter-active" aria-label="Filtros ativos">•</span>}
        </summary>
        <div className="history-filter-panel">
        {select("collective", "Registro", [["true", "Testes coletivos"]])}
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
        <button type="button" onClick={() => set({})}>Limpar filtros</button>
        </div>
      </details>
    );
  const query = JSON.stringify(focusRoll ? { roll: focusRoll } : filter);
  return { active, match, ui, query, criteria: focusRoll ? { roll: focusRoll } : filter, collectives, sessionsFailed };
}
