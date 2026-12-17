import { usePending } from "./useAppLifecycle";
import { EpisodeNotes } from "./EpisodeNotes";
import { useLayerBack } from "./useLayerBack";
import { useEffect, useRef, useState } from "react";
import type { EventRow } from "../supabase/functions/mesa/dice.ts";
import { NAMES } from "../supabase/functions/mesa/engine.ts";
import { db } from "./api";
import { Portrait } from "./Icons";
import { Breakdown, label } from "./Roller";
import { skills } from "./RollTools";
import { attributes } from "./stats";
import { exportGame } from "./RecoveryTools";
import type { Store } from "./useSheets";
import type { Member } from "./Team";
type Entry = { id: string; event: EventRow | null; completed: boolean };
type Test = {
  id: string;
  name: string;
  description: string;
  suggestion: { attr: string; skill: string; difficulty: string };
  ended?: string;
  cancelled: boolean;
  entries: Entry[];
};
type Episode = {
  id: string;
  number: number;
  name: string;
  participants: string[];
  notes?: string;
  started: string;
  ended?: string;
};
type Snapshot = { tests: Test[]; episodes: Episode[]; recent: string[] };
const date = (s: string) => new Date(s).toLocaleString("pt-BR");
export function Session(
  { director, own, sheets, people }: {
    director: boolean;
    own: string | null;
    sheets: Store;
    people: Member[];
  },
) {
  const [{ tests, episodes, recent }, update] = useState<Snapshot>({
    tests: [],
    recent: [],
    episodes: [],
  });
  const [open, toggle] = useState(false),
    [archive, history] = useState(false),
    [error, fail] = useState(""),
    [busy, lock] = useState(false);
  const [form, set] = useState(""),
    [request, renew] = useState(crypto.randomUUID());
  usePending(sheets, "Teste ou episódio em edição", !!form || busy);
  useLayerBack(open, () => toggle(false));
  const active = episodes.find((e) => !e.ended);
  const pending = tests.filter((t) => !t.ended);
  const members = people.filter((p) => p.status !== "archived");
  const gen = useRef(0);
  useEffect(() => {
    let mounted = true;
    async function load() {
      if (document.hidden) return;
      const n = ++gen.current;
      const { data, error } = await db!.rpc("session_sync", {
        p_archive: archive,
      });
      if (!mounted || n !== gen.current) return;
      if (error) {
        fail("Painel sem sincronização.");
        return;
      }
      fail((old) => old === "Painel sem sincronização." ? "" : old);
      update(data);
      window.dispatchEvent(
        new CustomEvent("mn-open-tests", {
          detail: (data as Snapshot).tests.filter((t) =>
            !t.ended && t.entries.some((e) => e.id === own && !e.completed)
          ).map((t) => t.id),
        }),
      );
    }
    const ch = db!.channel("session").on("postgres_changes", {
      event: "UPDATE",
      schema: "public",
      table: "session_signal",
    }, load).subscribe((s) => {
      if (s === "SUBSCRIBED") void load();
    });
    const timer = setInterval(load, 30000);
    const events = ["mn-sync", "mn-tests"];
    events.forEach((k) => window.addEventListener(k, load));
    void load();
    return () => {
      mounted = false;
      clearInterval(timer);
      events.forEach((k) => window.removeEventListener(k, load));
      void db!.removeChannel(ch);
    };
  }, [archive]);

  useEffect(() => {
    const close = (e: KeyboardEvent) => {
      if (e.key === "Escape" && !document.querySelector("dialog[open]")) {
        toggle(false);
      }
    };
    window.addEventListener("keydown", close);
    return () => window.removeEventListener("keydown", close);
  }, []);
  async function act(
    action: string,
    id: string,
    data: Record<string, unknown> = {},
  ) {
    if (
      busy ||
      (["end", "cancel"].includes(action) &&
        !confirm(
          action === "cancel"
            ? "Cancelar o teste? Os resultados permanecem registrados."
            : "Encerrar agora?",
        ))
    ) return;
    lock(true);
    fail("");
    try {
      const res = await db!.rpc("session_action", {
        p_action: action,
        p_id: id,
        p_data: data,
      });
      if (res.error) {
        fail(
          "Não foi possível confirmar. Confira os participantes e a sessão.",
        );
        return;
      }
      if (action === form) {
        set("");
        renew(crypto.randomUUID());
      }
      window.dispatchEvent(new Event("mn-tests"));
    } finally {
      lock(false);
    }
  }
  function review(e: Episode) {
    return (
      <details>
        <summary>Revisar recursos e conexões</summary>
        {members.filter((p) => e.participants.includes(p.id)).map((p) => {
          const f = sheets.rows(p.id);
          return (
            <p key={p.id}>
              <b>{p.name}</b> · {p.status === "linked"
                ? recent.includes(p.id)
                  ? "Ativo nos últimos 90 s"
                  : "Sem sinal recente"
                : "Sem vínculo"} · Adrenalina {Number(f.adrenaline ?? 1)}{" "}
              · Protagonismo {Number(f.hero ?? 1)} · EGO{" "}
              {f.egoUsed ? "usado" : "livre"} ·{" "}
              {Object.entries(f).filter(([k, v]) =>
                k.startsWith("experience:") && v && typeof v === "object" &&
                v.used
              ).length} experiências usadas
            </p>
          );
        })}
      </details>
    );
  }
  return (
    <>
      <button
        type="button"
        aria-live="polite"
        className={"session-open" + (pending.length ? " active" : "")}
        aria-expanded={open}
        title="Testes coletivos e episódios"
        onClick={() => toggle(!open)}
      >
        {pending.length
          ? "Teste · " + pending.length
          : active
          ? "Ep. " + active.number
          : "Sessão"}
      </button>
      <aside
        hidden={!open}
        className="session-panel"
        aria-label="Testes coletivos e episódios"
      >
        <div className="sc-row">
          <h2>Sessão</h2>
          <button type="button" onClick={() => toggle(false)}>Recolher</button>
        </div>
        {director && (
          <nav className="session-tabs" aria-label="Área da sessão">
            <button
              type="button"
              aria-pressed={!archive}
              onClick={() => history(false)}
            >
              Em andamento
            </button>
            <button
              type="button"
              aria-pressed={archive}
              onClick={() => history(true)}
            >
              Histórico de sessões
            </button>
          </nav>
        )}
        {director && !form && !archive && (
          <div className="action-grid">
            <button
              type="button"
              className="accent"
              onClick={() => set("test")}
            >
              + Teste coletivo
            </button>
            {!active && (
              <button type="button" onClick={() => set("episode")}>
                Iniciar episódio
              </button>
            )}
          </div>
        )}
        {error && <p role="status">{error}</p>}
        {form && !archive && (
          <form
            key={form}
            onSubmit={(e) => {
              e.preventDefault();
              const f = new FormData(e.currentTarget);
              void act(form, request, {
                name: f.get("name"),
                description: f.get("description"),
                number: f.get("number"),
                attr: f.get("attr"),
                skill: f.get("skill"),
                difficulty: f.get("difficulty"),
                people: f.getAll("person"),
              });
            }}
          >
            {form === "episode" && (
              <label>
                Número<input
                  required
                  type="number"
                  name="number"
                  min="1"
                  max="999999"
                  defaultValue={(episodes[0]?.number ?? 0) + 1}
                />
              </label>
            )}
            <label>
              {form === "test" ? "Nome do teste" : "Nome do episódio"}
              <input name="name" required={form === "test"} maxLength={160} />
            </label>
            <details>
              <summary>Participantes</summary>
              <button
                type="button"
                onClick={(e) => {
                  const list = Array.from(
                    e.currentTarget.form!.querySelectorAll<HTMLInputElement>(
                      "[name=person]",
                    ),
                  );
                  const all = list.every((x) => x.checked);
                  list.forEach((x) => x.checked = !all);
                }}
              >
                Todos / Nenhum
              </button>
              {members.map((p) => (
                <label key={p.id}>
                  <input
                    type="checkbox"
                    defaultChecked={p.status === "linked"}
                    value={p.id}
                    name="person"
                  />
                  {p.name}{" "}
                  {recent.includes(p.id) && (
                    <small>· Ativo nos últimos 90 s</small>
                  )}
                </label>
              ))}
            </details>
            {form === "test" && (
              <details>
                <summary>Referências e descrição</summary>
                <textarea
                  aria-label="Descrição"
                  name="description"
                  maxLength={3000}
                />
                <select name="attr" aria-label="Atributo sugerido">
                  <option value="">Atributo livre</option>
                  {attributes.map(([name], i) => (
                    <option key={name} value={i}>{name}</option>
                  ))}
                </select>
                <select name="skill" aria-label="Perícia de referência">
                  <option value="">Perícia livre</option>
                  {skills.map((s) => (
                    <option key={s.key} value={s.key}>{s.name}</option>
                  ))}
                </select>
                <select name="difficulty" aria-label="Dificuldade">
                  <option value="">Sem dificuldade</option>
                  {Object.values(NAMES).map(([n]) => (
                    <option key={n}>{n}</option>
                  ))}
                </select>
              </details>
            )}
            <button type="submit" disabled={busy} className="accent">
              {form === "test" ? "Solicitar teste" : "Iniciar"}
            </button>
            <button
              type="button"
              onClick={() => {
                set("");
                renew(crypto.randomUUID());
              }}
            >
              Voltar
            </button>
          </form>
        )}
        {!tests.some((t) => archive ? !!t.ended : !t.ended) && !form && (
          <p>
            {archive ? "Nenhum teste encerrado." : "Nenhum teste em andamento."}
          </p>
        )}
        {tests.filter((t) => archive ? !!t.ended : !t.ended).map((t) => {
          const done = t.entries.filter((e) => e.completed).length,
            me = t.entries.find((e) => e.id === own);
          const x = t.suggestion;
          return (
            <article key={t.id}>
              <h3>{t.name}</h3>
              <small>
                {[
                  t.description,
                  x.difficulty,
                  attributes[+x.attr]?.[0] && (x.attr !== null && x.attr !== ""
                    ? attributes[+x.attr][0]
                    : ""),
                  skills.find((s) => s.key === x.skill)?.name,
                ].filter(Boolean).join(" · ")}
              </small>
              <progress max={t.entries.length} value={done} />
              <small>
                {done} de {t.entries.length} concluídos{" "}
                {t.ended && (t.cancelled ? " · Cancelado" : " · Encerrado")}
              </small>
              {t.entries.map((e) => {
                const p = people.find((a) => a.id === e.id), r = e.event;
                return (
                  <details key={e.id}>
                    <summary>
                      <Portrait
                        value={sheets.rows(e.id).portrait}
                        fallback={p?.name[0] ?? "?"}
                      />
                      <b>{p?.name ?? r?.author ?? "Participante"}</b>
                      <span>{r ? label(r.result) : "—"}</span>
                      <small>
                        {e.completed
                          ? "Concluído"
                          : !r
                          ? "Aguardando"
                          : r.version > 1
                          ? "Rerrolando"
                          : "Rolou"}
                      </small>
                    </summary>
                    {r && (
                      <>
                        <small>{r.skill_label} · {date(r.at)}</small>
                        <Breakdown result={r.result} />
                      </>
                    )}
                  </details>
                );
              })}
              {!t.ended && me && !me.completed && (
                <div className="action-grid">
                  <button
                    type="button"
                    className="accent"
                    onClick={() => {
                      if (me.event) {
                        window.dispatchEvent(
                          new CustomEvent("mn-show-roll", {
                            detail: me.event.roll_id,
                          }),
                        );
                        window.dispatchEvent(new Event("mn-history"));
                      } else {window.dispatchEvent(
                          new CustomEvent("mn-collective", {
                            detail: {
                              id: own,
                              i: 0,
                              skill: "stat01",
                              manual: true,
                              name: t.name,
                              test: t.id,
                            },
                          }),
                        );}
                    }}
                  >
                    {me.event ? "Ver rolagem" : "Abrir rolador manual"}
                  </button>
                  {me.event && (
                    <button
                      type="button"
                      disabled={busy ||
                        me.event.result.kind === "mnemosyne" &&
                          me.event.result.roll.phase === "choose-loss"}
                      onClick={() => act("complete", t.id)}
                    >
                      Concluir
                    </button>
                  )}
                </div>
              )}
              {director && !t.ended && (
                <div className="action-grid">
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => act("end", t.id)}
                  >
                    Encerrar teste
                  </button>
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => act("cancel", t.id)}
                  >
                    Cancelar teste
                  </button>
                </div>
              )}
            </article>
          );
        })}
        {episodes.filter((e) => archive ? !!e.ended : !e.ended).map((e) => (
          <article key={e.id}>
            <h3>Episódio {e.number} · {e.name}</h3>
            <small>{date(e.started)} {e.ended && "até " + date(e.ended)}</small>
            {director && review(e)}
            {director && !e.ended && (
              <>
                <EpisodeNotes
                  id={e.id}
                  sheets={sheets}
                  saved={e.notes ?? ""}
                />
                <button
                  type="button"
                  onClick={() =>
                    exportGame().catch(() => fail("Falha ao gerar a cópia."))}
                >
                  Baixar campanha
                </button>
              </>
            )}
            {director && e.ended && (
              <>
                <p>{e.notes}</p>
                {!active && (
                  <button
                    type="button"
                    onClick={() => act("resume", e.id)}
                  >
                    Retomar
                  </button>
                )}
              </>
            )}
            <button
              type="button"
              onClick={() => {
                window.dispatchEvent(
                  new CustomEvent("mn-episode", { detail: e.id }),
                );
                window.dispatchEvent(new Event("mn-history"));
              }}
            >
              Histórico do episódio
            </button>
          </article>
        ))}
      </aside>
    </>
  );
}
