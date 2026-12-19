import { confirmAction } from "./confirmAction";
import { usePending } from "./useAppLifecycle";
import { EpisodeNotes } from "./EpisodeNotes";
import { useEffect, useRef, useState } from "react";
import type { EventRow } from "../supabase/functions/mesa/dice.ts";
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
export function Hub(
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
  const [archive, history] = useState(false),
    [error, fail] = useState(""),
    [ready, setReady] = useState(false),
    [busy, lock] = useState(false);
  const [form, set] = useState(""),
    [request, renew] = useState(crypto.randomUUID());
  usePending(sheets, "Teste ou episódio em edição", !!form || busy);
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
        setReady(false);
        fail("Painel sem sincronização.");
        return;
      }
      setReady(true);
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

  async function act(
    action: string,
    id: string,
    data: Record<string, unknown> = {},
  ) {
    if (
      busy ||
      (["end", "cancel"].includes(action) &&
        !await confirmAction(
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
    <section className="hub-page session-panel" aria-label="Hub da sessão">
      <div className="hub-heading">
        <div>
          <span className="rule" />
          <p className="hub-kicker">CENTRAL DE OPERAÇÕES</p>
          <h1>Hub</h1>
          <p className="hub-description">Acompanhe a sessão, os testes coletivos e os episódios em um só lugar.</p>
        </div>
        <div className={"hub-live" + (error ? " is-error" : "")}><span aria-hidden="true" /> {error || (ready ? "Sessão sincronizada" : "Conectando...")}</div>
      </div>
      <div className="hub-overview" aria-label="Resumo da sessão">
        <article><small>TESTES ATIVOS</small><strong>{pending.length}</strong><span>{pending.length === 1 ? "teste em andamento" : "testes em andamento"}</span></article>
        <article><small>EPISÓDIO ATUAL</small><strong>{active ? String(active.number).padStart(2, "0") : "—"}</strong><span>{active ? active.name || "Em andamento" : "Nenhum episódio ativo"}</span></article>
        <article><small>PARTICIPANTES</small><strong>{members.length}</strong><span>{recent.length} com sinal recente</span></article>
      </div>
        {director && (
          <nav className="session-tabs hub-tabs" aria-label="Área da sessão">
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
          <div className="action-grid hub-actions">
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
              const description = String(f.get("description") ?? "").trim();
              void act(
                form,
                request,
                form === "test"
                  ? { description }
                  : {
                    name: f.get("name"),
                    number: f.get("number"),
                    people: f.getAll("person"),
                  },
              );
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
            {form === "test"
              ? (
                <label>
                  Descrição
                  <small>O teste será enviado automaticamente a todos os jogadores vinculados.</small>
                  <textarea
                    required
                    rows={3}
                    name="description"
                    maxLength={3000}
                    onChange={(e) =>
                      e.target.setCustomValidity(
                        e.target.value.trim() ? "" : "Informe a descrição.",
                      )}
                  />
                </label>
              )
              : (
                <label>
                  Nome do episódio<input name="name" maxLength={160} />
                </label>
              )}
            {form === "episode" && (
              <fieldset className="participants">
                <legend>Participantes</legend>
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
              </fieldset>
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
    </section>
  );
}
