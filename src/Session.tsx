import { confirmAction } from "./confirmAction";
import { usePending } from "./useAppLifecycle";
import { EpisodeNotes } from "./EpisodeNotes";
import { useLayerBack } from "./useLayerBack";
import { useEffect, useRef, useState } from "react";
import type { EventRow } from "../supabase/functions/mesa/dice.ts";
import { db } from "./api";
import { Portrait } from "./Icons";
import { Breakdown, label } from "./Roller";
import { skills } from "./RollTools";
import { attributes } from "./stats";
import { Button } from "./ui/Button";
import { UiIcon } from "./ui/UiIcon";
import type { ReactNode } from "react";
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
function EpisodeCard({ episode: e, sheets, review, canResume, busy, onResume, onHistory }: {
  episode: Episode;
  sheets: Store;
  review: ReactNode;
  canResume: boolean;
  busy: boolean;
  onResume: () => void;
  onHistory: () => void;
}) {
  const [panel, select] = useState<"team" | "notes" | null>(null);
  const teamId = "episode-team-" + e.id, notesId = "episode-notes-" + e.id;
  const actions = <>
    <Button variant="ghost" aria-expanded={panel === "team"} aria-controls={teamId}
      onClick={() => select(panel === "team" ? null : "team")}><UiIcon name="users" />Equipe</Button>
    <Button variant="ghost" aria-expanded={panel === "notes"} aria-controls={notesId}
      onClick={() => select(panel === "notes" ? null : "notes")}><UiIcon name="pencil" />Anotações</Button>
    <Button variant="ghost" aria-label="Histórico do episódio" onClick={onHistory}><UiIcon name="activity" />Histórico</Button>
  </>;
  return <article className="hub-episode">
    <div className="hub-episode-heading">
      <div className="hub-episode-index"><small>Episódio</small><strong>{String(e.number).padStart(2, "0")}</strong></div>
      <div className="hub-episode-info">
        <div className="hub-episode-status" data-active={!e.ended}>{e.ended ? "Encerrado" : "Em andamento"}</div>
        <h3>{e.name || "Sem título"}</h3>
        <small>{date(e.started)}{e.ended && " até " + date(e.ended)} · {e.participants.length} {e.participants.length === 1 ? "participante" : "participantes"}</small>
      </div>
    </div>
    {e.ended ? <>
      <div className="hub-episode-actions">
        {actions}
        {canResume && <Button className="hub-episode-end" onClick={onResume} disabled={busy}>Retomar</Button>}
      </div>
      <div className="hub-episode-panel" id={notesId} hidden={panel !== "notes"}>
        <p className="hub-episode-note">{e.notes || "Nenhuma anotação."}</p>
      </div>
    </> : <EpisodeNotes id={e.id} saved={e.notes ?? ""} sheets={sheets}
      notesId={notesId} notesOpen={panel === "notes"} actions={actions} />}
    <div className="hub-episode-panel" id={teamId} hidden={panel !== "team"}>{review}</div>
  </article>;
}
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
  const [status, setStatus] = useState<"loading" | "ready" | "error">("loading");
  const [loaded, setLoaded] = useState(false);
  const [form, set] = useState(""),
    [request, renew] = useState(crypto.randomUUID());
  usePending(sheets, "Teste ou episódio em edição", !!form || busy);
  useLayerBack(!director && open, () => toggle(false));
  const active = episodes.find((e) => !e.ended);
  const pending = tests.filter((t) => !t.ended);
  const visibleTests = archive ? tests.filter((t) => !!t.ended) : pending;
  const visibleEpisodes = episodes.filter((e) => archive ? !!e.ended : !e.ended);
  const members = people.filter((p) => p.status !== "archived");
  const gen = useRef(0);
  useEffect(() => {
    let mounted = true;
    async function load() {
      if (document.hidden) return;
      const n = ++gen.current;
      let data: Snapshot;
      try {
        const result = await db!.rpc("session_sync", { p_archive: archive })
          .abortSignal(AbortSignal.timeout(20000));
        if (result.error || !result.data) throw result.error ?? new Error();
        data = result.data;
      } catch {
        if (mounted && n === gen.current) setStatus("error");
        return;
      }
      if (!mounted || n !== gen.current) return;
      setStatus("ready");
      setLoaded(true);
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
  }, [archive, own]);

  useEffect(() => {
    if (director) return;
    const close = (e: KeyboardEvent) => {
      if (e.key === "Escape" && !document.querySelector("dialog[open]")) {
        toggle(false);
      }
    };
    window.addEventListener("keydown", close);
    return () => window.removeEventListener("keydown", close);
  }, [director]);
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
      }).abortSignal(AbortSignal.timeout(20000));
      if (res.error) {
        fail("Não foi possível confirmar a alteração. Confira os dados ou atualize a sessão.");
        window.dispatchEvent(new Event("mn-tests"));
        return;
      }
      if (action === form) {
        set("");
        renew(crypto.randomUUID());
      }
      window.dispatchEvent(new Event("mn-tests"));
    } catch {
      fail("Alteração sem confirmação. Atualize a sessão antes de tentar novamente.");
      window.dispatchEvent(new Event("mn-tests"));
    } finally {
      lock(false);
    }
  }
  function review(e: Episode) {
    const participants = members.filter((p) => e.participants.includes(p.id));
    return <div className="hub-episode-team">
      {!participants.length && <p>Nenhum participante disponível.</p>}
      {participants.map((p) => {
        const f = sheets.rows(p.id);
        const connection = p.status === "linked"
          ? recent.includes(p.id) ? "Ativo nos últimos 90 s" : "Sem sinal recente"
          : "Sem vínculo";
        return <div className="hub-participant" key={p.id}>
          <div className="hub-participant-identity">
            <Portrait value={f.portrait} fallback={p.name[0] ?? "?"} />
            <div><b>{p.name}</b><small>{connection}</small></div>
          </div>
          <dl className="hub-participant-resources">
            <div><dt>Adrenalina</dt><dd>{Number(f.adrenaline ?? 1)}</dd></div>
            <div><dt>Protagonismo</dt><dd>{Number(f.hero ?? 1)}</dd></div>
            <div><dt>EGO</dt><dd>{f.egoUsed ? "Usado" : "Livre"}</dd></div>
            <div><dt>Experiências usadas</dt><dd>{Object.entries(f).filter(([k, v]) =>
              k.startsWith("experience:") && v && typeof v === "object" && v.used
            ).length}</dd></div>
          </dl>
        </div>;
      })}
    </div>;
  }
  function showEpisodeHistory(id: string) {
    window.dispatchEvent(new CustomEvent("mn-episode", { detail: id }));
    window.dispatchEvent(new Event("mn-history"));
  }
  const editor = (
    <form
      className="hub-editor"
      key={form}
      onSubmit={(e) => {
        e.preventDefault();
        const f = new FormData(e.currentTarget);
        const description = String(f.get("description") ?? "").trim();
        const short = description.length <= 160 &&
          !description.includes("\n");
        void act(form, request, {
          name: form === "episode"
            ? f.get("name")
            : short
            ? description
            : "Teste coletivo",
          description: short ? null : description,
          number: f.get("number"),
          people: f.getAll("person"),
        });
      }}
    >
      <div className="hub-editor-fields">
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
      </div>
      <fieldset className="participants">
        <legend>Participantes</legend>
        <Button variant="ghost"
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
        </Button>
        <div className="hub-participant-list">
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
        </div>
      </fieldset>
      <div className="action-grid">
        <Button type="submit" disabled={busy || status !== "ready"} variant="primary">
          {form === "test" ? "Solicitar teste" : "Iniciar"}
        </Button>
        <Button variant="ghost"
          disabled={busy}
          onClick={() => {
            set("");
            renew(crypto.randomUUID());
          }}
        >
          Voltar
        </Button>
      </div>
    </form>
  );
  const episodeContent = visibleEpisodes.map((e) => director
    ? <EpisodeCard key={e.id} episode={e} sheets={sheets} review={review(e)}
        canResume={!active} busy={busy} onResume={() => void act("resume", e.id)}
        onHistory={() => showEpisodeHistory(e.id)} />
    : <article key={e.id}>
        <h3>Episódio {e.number} · {e.name}</h3>
        <small>{date(e.started)} {e.ended && "até " + date(e.ended)}</small>
        <button type="button" onClick={() => showEpisodeHistory(e.id)}>Histórico do episódio</button>
      </article>);
  const content = (
    <>
        {director && <div className="hub-heading">
          <div className="title">
            <div><span className="rule" /><h1>Hub do Diretor</h1></div>
          </div>
          <div className="hub-sync">
            <small role="status" data-status={status}>{status === "loading" ? "Carregando sessão…" : status === "error" ? "Sem atualização da sessão" : "Dados atualizados"}</small>
            <Button variant="ghost" onClick={() => window.dispatchEvent(new Event("mn-tests"))}>Atualizar</Button>
          </div>
        </div>}
        {!director && status === "loading" && <p role="status">Carregando sessão…</p>}
        {!director && status === "error" && <p role="status">Painel sem sincronização.</p>}
        {director && status === "error" && <p role="alert">{loaded ? "Exibindo os últimos dados recebidos. Tente atualizar." : "Não foi possível carregar a sessão. Tente atualizar."}</p>}
        {director && (
          <nav className="session-tabs" aria-label="Área da sessão">
            <button
              type="button"
              aria-pressed={!archive}
              disabled={busy || !!form}
              onClick={() => history(false)}
            >
              Em andamento
            </button>
            <button
              type="button"
              aria-pressed={archive}
              disabled={busy || !!form}
              onClick={() => history(true)}
            >
              Histórico de sessões
            </button>
          </nav>
        )}
        {error && <p role="status">{error}</p>}
        <div className={director ? "hub-content" : undefined}>
        <section aria-label="Testes coletivos">
        {director && <div className="hub-section-heading">
          <div>
            <h2>Testes coletivos</h2>
            {loaded && visibleTests.length > 0 && <small>{visibleTests.length} {archive ? (visibleTests.length === 1 ? "encerrado" : "encerrados") : "em andamento"}</small>}
          </div>
          {loaded && !archive && !form && (
            <Button variant="primary" disabled={status !== "ready" || busy} onClick={() => set("test")}>
              <UiIcon name="plus" /> Novo teste
            </Button>
          )}
        </div>}
        {form === "test" && !archive && editor}
        {loaded && visibleTests.length === 0 && form !== "test" && (
          <p className={director ? "hub-empty" : undefined}>
            {archive ? "Nenhum teste encerrado." : "Nenhum teste em andamento."}
          </p>
        )}
        <div className={director ? "hub-test-list" : undefined}>
        {visibleTests.map((t) => {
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
              <progress aria-label={"Progresso de " + t.name} max={Math.max(1, t.entries.length)} value={done} />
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
                  <Button disabled={busy} onClick={() => act("end", t.id)}>Encerrar teste</Button>
                  <Button variant="danger" disabled={busy} onClick={() => act("cancel", t.id)}>Cancelar teste</Button>
                </div>
              )}
            </article>
          );
        })}
        </div>
        </section>
        {director ? (
          <details className="hub-records">
            <summary>
              <span>Episódios</span>
              {loaded && <small>{archive
                ? visibleEpisodes.length + (visibleEpisodes.length === 1 ? " encerrado" : " encerrados")
                : active ? "Ep. " + active.number + " em andamento" : "Nenhum episódio ativo"}</small>}
              <UiIcon name="chevron" />
            </summary>
            <div className="hub-records-body">
              {loaded && !archive && !active && !form && (
                <Button disabled={status !== "ready" || busy} onClick={() => set("episode")}>
                  <UiIcon name="plus" /> Iniciar episódio
                </Button>
              )}
              {form === "episode" && !archive && editor}
              {episodeContent}
            </div>
          </details>
        ) : <section aria-label="Episódios">{episodeContent}</section>}
        </div>
    </>
  );
  if (director) return <section className="director-hub session-content" aria-label="Hub do Diretor">{content}</section>;
  return <>
    <button type="button" aria-live="polite"
      className={"session-open" + (pending.length ? " active" : "")}
      aria-expanded={open} aria-controls="session-panel"
      title="Testes coletivos e episódios" onClick={() => toggle(!open)}>
      {pending.length ? "Teste · " + pending.length : active ? "Ep. " + active.number : "Sessão"}
    </button>
    <aside hidden={!open} id="session-panel" className="session-panel session-content" aria-label="Testes coletivos e episódios">
      <div className="sc-row"><h2>Sessão</h2><button type="button" onClick={() => toggle(false)}>Recolher</button></div>
      {content}
    </aside>
  </>;
}
