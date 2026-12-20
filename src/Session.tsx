import "./scenes.css";
import { persist, read } from "./local";
import { NAMES, successes } from "../supabase/functions/mesa/engine.ts";
import { confirmAction } from "./confirmAction";
import { usePending } from "./useAppLifecycle";
import { EpisodeNotes } from "./EpisodeNotes";
import { memo, useEffect, useMemo, useRef, useState } from "react";
import type { CollectiveRecord } from "./rollHistory";
import { TestComposer } from "./TestComposer";
import { db } from "./api";
import { Portrait } from "./Icons";
import { Breakdown, label } from "./Roller";
import { Countdown, invitation, testTitle } from "./RollTools";
import { Button } from "./ui/Button";
import { Accordion } from "./ui/Accordion";
import { UiIcon } from "./ui/UiIcon";
import { DirectorAdrenaline, Pressure } from "./Pressure";
import { AbilityList } from "./SceneMechanics";
import type { EnemyAbility } from "./enemyAbilities";
import type { Point } from "./networkModel";
import type { ReactNode } from "react";
import type { Store } from "./useSheets";
import type { Member } from "./Team";
type Episode = {
  id: string;
  number: number;
  name: string;
  participants: string[];
  notes?: string;
  started: string;
  ended?: string;
};
type Snapshot = {
  adrenaline?: number;
  adrenaline_revision?: number;
  pressure?: number;
  pressure_revision?: number;
  tests: CollectiveRecord[];
  server_now?: string;
  episodes: Episode[];
  recent: string[];
};
const day = (s: string) => new Date(s).toLocaleDateString("pt-BR");
const time = (s: string) => new Date(s).toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit" });
const date = (s: string) => day(s) + " · " + time(s);
const episodeDate = (e: Episode) => date(e.started) + (e.ended ? " – " +
  (day(e.started) === day(e.ended) ? time(e.ended) : date(e.ended)) : "");
function EpisodeCard({ episode: e, sheets, review, canResume, busy, onResume, onDelete, onHistory }: {
  episode: Episode;
  sheets: Store;
  review: ReactNode;
  canResume: boolean;
  busy: boolean;
  onResume: () => void;
  onDelete: () => void;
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
        <small>{episodeDate(e)} · {e.participants.length} {e.participants.length === 1 ? "participante" : "participantes"}</small>
      </div>
    </div>
    {e.ended ? <>
      <div className="hub-episode-actions">
        {actions}
        {canResume && <Button className="hub-episode-end" onClick={onResume} disabled={busy}>Retomar</Button>}
        <Button variant="danger" onClick={onDelete} disabled={busy}><UiIcon name="trash" />Excluir episódio</Button>
      </div>
      <div className="hub-episode-panel" id={notesId} hidden={panel !== "notes"}>
        <p className="hub-episode-note">{e.notes || "Nenhuma anotação."}</p>
      </div>
    </> : <EpisodeNotes id={e.id} saved={e.notes ?? ""} sheets={sheets}
      notesId={notesId} notesOpen={panel === "notes"} actions={actions} />}
    <div className="hub-episode-panel" id={teamId} hidden={panel !== "team"}>{review}</div>
  </article>;
}
type ActionModule = { id: string; name: string; kind: string; color?: string; abilities?: EnemyAbility[]; nodes?: Point[] };
function HubActionGroup({ source, abilities, color }: { source: string; abilities: EnemyAbility[]; color?: string }) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const grid = ref.current?.querySelector<HTMLElement>(".enemy-actions");
    if (!grid || typeof ResizeObserver === "undefined") return;
    const cards = Array.from(grid.querySelectorAll<HTMLElement>(":scope > .enemy-advantage"));
    let frame = 0, width = -1;
    const pack = () => {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(() => {
        const nextWidth = grid.clientWidth;
        if (nextWidth !== width) {
          width = nextWidth;
          grid.style.removeProperty("--hub-columns");
          const heights = cards.map(card => card.offsetHeight);
          const columns = Math.min(cards.length, Math.max(1, Math.floor((width + 8) / 280)));
          if (columns >= 3 && cards.length === 3 && Math.max(...heights) >= 2 * Math.min(...heights)) {
            grid.style.setProperty("--hub-columns", "2");
          }
        }
        const spans = cards.map(card => Math.ceil((card.offsetHeight + 8) / 4));
        cards.forEach((card, i) => { card.style.gridRowEnd = "span " + Math.max(1, spans[i]); });
        grid.dataset.packed = "true";
      });
    };
    const observer = new ResizeObserver(pack);
    observer.observe(grid);
    cards.forEach(card => observer.observe(card));
    pack();
    return () => {
      observer.disconnect();
      cancelAnimationFrame(frame);
      delete grid.dataset.packed;
      grid.style.removeProperty("--hub-columns");
      cards.forEach(card => card.style.removeProperty("grid-row-end"));
    };
  }, [abilities]);
  return <div ref={ref} className="hub-special-group">
    <h3 className="hub-special-source" style={color && /^#[0-9a-f]{6}$/i.test(color) ? { color } : undefined}>{source}</h3>
    <AbilityList item={{ abilities }} />
  </div>;
}
const HubSpecialActions = memo(function HubSpecialActions() {
  const [modules, setModules] = useState<ActionModule[]>([]);
  const [status, setStatus] = useState<"loading" | "ready" | "error">("loading");
  useEffect(() => {
    let alive = true, generation = 0;
    let lastSnapshot: string | undefined;
    let pending = false, queued = false;
    async function load() {
      if (!alive || document.hidden) return;
      if (pending) { queued = true; return; }
      pending = true;
      const request = ++generation;
      try {
        const result = await db!.rpc("scene_snapshot").abortSignal(AbortSignal.timeout(20000));
        if (result.error || !result.data) throw result.error ?? new Error();
        if (alive && request === generation) {
          const next = result.data.modules ?? [];
          const signature = JSON.stringify(next);
          if (signature !== lastSnapshot) {
            lastSnapshot = signature;
            setModules(next);
          }
          setStatus("ready");
        }
      } catch {
        if (alive && request === generation) { lastSnapshot = undefined; setModules([]); setStatus("error"); }
      } finally {
        pending = false;
        if (alive && queued) { queued = false; void load(); }
      }
    }
    const channel = db!.channel("hub-active-actions").on("postgres_changes", {
      schema: "public", table: "scene_signal", event: "UPDATE",
    }, load).subscribe(state => { if (state === "SUBSCRIBED") void load(); });
    const timer = setInterval(load, 15000);
    window.addEventListener("mn-sync", load);
    document.addEventListener("visibilitychange", load);
    void load();
    return () => {
      alive = false;
      clearInterval(timer);
      window.removeEventListener("mn-sync", load);
      document.removeEventListener("visibilitychange", load);
      void db!.removeChannel(channel);
    };
  }, []);
  const groups = useMemo(() => {
    const groups: { key: string; source: string; abilities: EnemyAbility[]; color?: string }[] = [];
    function collect(key: string, source: string, abilities?: EnemyAbility[], color?: string) {
      const special = abilities?.filter(a => a.cost !== undefined) ?? [];
      if (special.length) groups.push({ key, source, abilities: special, color });
    }
    for (const m of modules) {
      if (!["enemy", "counter", "chase", "net"].includes(m.kind)) continue;
      const source = m.name || "Sem título";
      collect(m.id, source, m.abilities, m.color);
      if (m.kind === "net") for (const n of m.nodes ?? []) {
        const label = source + " / " + (n.name || "Nó");
        collect(m.id + "/" + n.id, label, n.abilities);
        for (const c of n.controls ?? []) collect(m.id + "/" + n.id + "/" + c.id, label + " / " + c.label, c.abilities);
      }
    }
    return groups;
  }, [modules]);
  return <section className="hub-resource hub-special-actions" aria-label="Ações especiais da cena">
    <div className="resource-heading"><h2><UiIcon name="zap" />Ações especiais</h2><small>{groups.reduce((sum, g) => sum + g.abilities.length, 0)}</small></div>
    {status !== "ready" ? <p className="hub-empty" role="status">{status === "loading" ? "Carregando cena…" : "Cena indisponível. Atualize para tentar novamente."}</p>
      : !groups.length ? <p className="hub-empty">Nenhuma ação especial na cena ativa.</p>
      : <div className="hub-special-list">{groups.map(g => <HubActionGroup key={g.key} source={g.source} abilities={g.abilities} color={g.color} />)}</div>}
  </section>;
});
export function Session(
  { director, own, sheets, people }: {
    director: boolean;
    own: string | null;
    sheets: Store;
    people: Member[];
  },
) {
  const [snapshot, update] = useState<Snapshot>({
    tests: [],
    recent: [],
    episodes: [],
  });
  const { tests, episodes, recent } = snapshot;
  const [error, fail] = useState(""),
    [busy, lock] = useState(false);
  const [status, setStatus] = useState<"loading" | "ready" | "error">("loading");
  const [loaded, setLoaded] = useState(false);
  const [episodeOpen, editEpisode] = useState(false),
    [request, renew] = useState(crypto.randomUUID());
  const [testId, resetTest] = useState(crypto.randomUUID());
  const [draft, markDraft] = useState(false);
  const [offset, syncClock] = useState(0);
  usePending(sheets, "Alteração da sessão em andamento", draft || episodeOpen || busy);
  const active = episodes.find((e) => !e.ended);
  const retainedKey = "mn.hub.tests." + sheets.scope;
  const [retained, retain] = useState<string[]>(() => read(retainedKey, []));
  useEffect(() => { persist(retainedKey, retained); }, [retainedKey, retained]);
  const members = people.filter((p) => p.status !== "archived");
  const gen = useRef(0);
  useEffect(() => {
    let mounted = true, wake = 0;
    async function load() {
      if (document.hidden) return;
      const n = ++gen.current, sent = Date.now();
      let data: Snapshot;
      try {
        const result = await db!.rpc("session_sync", { p_archive: director })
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
      const received = Date.now();
      const skew = data.server_now ? Date.parse(data.server_now) - (sent + received) / 2 : 0;
      syncClock(skew);
      update(data);
      if (director) retain(old => [...new Set([...old, ...data.tests.filter(t => !t.ended).map(t => t.id)])]);
      clearTimeout(wake);
      const deadlines = data.tests.flatMap(t => t.entries.flatMap(e =>
        !e.completed && e.deadline ? [Date.parse(e.deadline) - skew] : []));
      if (deadlines.length) wake = window.setTimeout(load, Math.max(150, Math.min(...deadlines) - received + 100));
      window.dispatchEvent(new Event("mn-session-updated"));
      if (!director && own) window.dispatchEvent(new CustomEvent("mn-open-tests", {
        detail: data.tests.map(t => invitation(t, own, skew)).filter(Boolean),
      }));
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
      clearTimeout(wake);
      events.forEach((k) => window.removeEventListener(k, load));
      void db!.removeChannel(ch);
    };
  }, [own, director]);

  async function act(
    action: string,
    id: string,
    data: Record<string, unknown> = {},
  ) {
    if (
      busy ||
      (["end", "cancel", "delete_episode"].includes(action) &&
        !await confirmAction(
          action === "delete_episode"
            ? "Excluir este episódio dos registros? Testes e rolagens serão preservados."
            : action === "cancel"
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
        fail(res.error.code === "40001"
          ? "O recurso mudou em outra tela. Confira o nível atualizado."
          : "Não foi possível confirmar a alteração. Confira os dados ou atualize a sessão.");
        window.dispatchEvent(new Event("mn-tests"));
        return;
      }
      if ((action === "pressure" || action === "adrenaline") && typeof data.revision === "number") {
        const revision = data.revision;
        const versionKey = `${action}_revision` as const;
        // A newer Realtime snapshot may have arrived before this response.
        update(old => old[versionKey] === revision
          ? { ...old, [action]: Number(data.value), [versionKey]: revision + 1 }
          : old);
      }
      if (action === "test") {
        resetTest(crypto.randomUUID());
        markDraft(false);
      }
      if (action === "episode") {
        editEpisode(false);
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
  function resource(key: "pressure" | "adrenaline") {
    const revision = snapshot[`${key}_revision`];
    const value = status === "ready" && revision !== undefined ? snapshot[key] : undefined;
    return { value, disabled: busy, change(target: number) {
      if (value !== undefined) void act(key, crypto.randomUUID(), { value: target, revision });
    } };
  }
  if (!director) return <div className="session-player-context">
    <Pressure value={resource("pressure").value} />
    <span className="episode-context" aria-live="polite" title={active?.name || undefined}>
      {active ? <><span>EP. {String(active.number).padStart(2, "0")}</span><strong>{active.name || "Sem título"}</strong></> : <strong>MNEMOSYNE <span>//</span> OS</strong>}
    </span>
  </div>;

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
      key={request}
      onSubmit={(e) => {
        e.preventDefault();
        const f = new FormData(e.currentTarget);
        void act("episode", request, {
          name: f.get("name"),
          number: f.get("number"),
          people: f.getAll("person"),
        });
      }}
    >
      <div className="hub-editor-fields">
        <label>Número<input required type="number" name="number" min="1" max="999999"
          defaultValue={(episodes[0]?.number ?? 0) + 1} /></label>
        <label>Nome do episódio<input name="name" maxLength={160} /></label>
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
          Iniciar
        </Button>
        <Button variant="ghost"
          disabled={busy}
          onClick={() => {
            editEpisode(false);
            renew(crypto.randomUUID());
          }}
        >
          Voltar
        </Button>
      </div>
    </form>
  );
  const pending = tests.filter(t => !t.ended);
  const visibleTests = tests.filter(t => !t.ended || retained.includes(t.id));
  const episodeContent = episodes.map((e) => <EpisodeCard key={e.id} episode={e} sheets={sheets} review={review(e)}
        canResume={!active} busy={busy || status !== "ready"} onResume={() => void act("resume", e.id)}
        onDelete={() => void act("delete_episode", e.id)}
        onHistory={() => showEpisodeHistory(e.id)} />
    );
  return (
    <section className="director-hub session-content" aria-label="Hub do Diretor">
      <div className="hub-heading">
        <div className="title">
          <div><span className="rule" /><h1>Hub do Diretor</h1></div>
        </div>
        <div className="hub-sync">
          <small role="status" data-status={status}>{status === "loading" ? "Carregando sessão…" : status === "error" ? "Sem atualização da sessão" : "Dados atualizados"}</small>
          <Button variant="ghost" onClick={() => window.dispatchEvent(new Event("mn-sync"))}>Atualizar</Button>
        </div>
      </div>
      {status === "error" && <p role="alert">{loaded ? "Exibindo os últimos dados recebidos. Tente atualizar." : "Não foi possível carregar a sessão. Tente atualizar."}</p>}
      {error && <p role="status">{error}</p>}
      <div className="hub-content">
        <div className="hub-resources">
          <Pressure {...resource("pressure")} />
          <DirectorAdrenaline {...resource("adrenaline")} />
          <HubSpecialActions />
        </div>
        <div className="hub-operations">
          <section className="hub-tests" aria-label="Testes coletivos">
            <div className="hub-section-heading">
              <div>
                <h2>Testes coletivos</h2>
                {loaded && visibleTests.length > 0 && <small>{pending.length} em andamento</small>}
              </div>
              <Button variant="ghost" onClick={() => {
                window.dispatchEvent(new Event("mn-collective-history"));
                window.dispatchEvent(new Event("mn-history"));
              }}><UiIcon name="activity" /> Histórico</Button>
            </div>
            {loaded && <TestComposer key={testId} members={members.filter(p => p.status === "linked")}
              disabled={busy || status !== "ready"} submit={data => void act("test", testId, data)} dirty={markDraft} />}
            <div className="hub-test-list">
              {visibleTests.map(t => {
                const rolled = t.entries.filter(e => e.event).length;
                const waiting = t.entries.some(e => !e.event && !e.completed);
                const until = Math.max(...t.entries.filter(e => !e.completed && e.deadline &&
                  (!waiting || !e.event)).map(e => Date.parse(e.deadline!) - offset));
                return <article key={t.id} data-test-state={t.cancelled ? "cancelled" : t.ended ? "ended" : "active"}>
                  <div className="test-brief">
                    <div className="test-status">
                      <h3><UiIcon name="users" />{testTitle(t)}</h3>
                      <span>{t.ended ? (t.cancelled ? "Cancelado" : "Encerrado") : <>{waiting ? "Entrada " : "Ajustes "}<Countdown until={until} /></>}</span>
                      {t.ended && <button type="button" className="test-dismiss" title="Retirar do hub" aria-label="Retirar do hub" onClick={() => retain(old => old.filter(id => id !== t.id))}><svg aria-hidden="true" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round"><path d="m6 6 12 12M18 6 6 18" /></svg></button>}
                    </div>
                    <small>Rolagens {rolled}/{t.entries.length}</small>
                    {t.description && <p className="test-description">{t.description}</p>}
                  </div>
                  <div className="test-results">
                    {t.entries.map(e => {
                      const p = people.find(a => a.id === e.id), r = e.event;
                      const identity = <><Portrait value={sheets.rows(e.id).portrait} fallback={p?.name[0] ?? "?"} />
                        <b>{p?.name ?? r?.author ?? "Participante"}</b></>;
                      const difficulty = /^(\d+) (.+)$/.exec(t.suggestion?.difficulty ?? "");
                      const level = difficulty && Object.entries(NAMES).find(([, names]) => names.includes(difficulty[2]));
                      const outcome = level && difficulty && r?.result.kind === "mnemosyne" && r.result.roll.phase !== "choose-loss" && !t.cancelled
                        ? successes(r.result.roll.dice).filter(g => g.level >= Number(level[0])).length >= Number(difficulty[1]) ? "pass" : "fail" : undefined;
                      return r ? <details key={e.id}>
                        <summary data-outcome={outcome}>{identity}
                          <span>{outcome && (outcome === "pass" ? "Passou · " : "Falhou · ")}{label(r.result)}</span>
                          <small>{r.result.kind === "mnemosyne" && r.result.roll.phase === "choose-loss"
                            ? "Escolhendo perda" : e.completed ? "Concluído"
                            : waiting || t.entries.length > 1 ? <>Ajustes <Countdown until={Date.parse(e.deadline ?? "") - offset} /></> : "Rolagem enviada"}</small>
                        </summary>
                        <small>{r.skill_label} · {time(r.at)}</small>
                        <Breakdown result={r.result} />
                      </details> : <div className="test-waiting" key={e.id}>{identity}
                        <small>{e.completed ? "Não rolou" : "Aguardando"}</small></div>;
                    })}
                  </div>
                  {!t.ended && <div className="test-management">
                    <Button disabled={busy || !waiting} title={waiting ? "Estender duração" : "Entrada encerrada"} onClick={() => act("extend", t.id)}>+15 s</Button>
                    <Button variant="ghost" disabled={busy} title="Encerrar teste" aria-label="Encerrar teste" onClick={() => act("end", t.id)}><UiIcon name="check" /></Button>
                    <Button variant="ghost" disabled={busy} title="Cancelar teste" aria-label="Cancelar teste" onClick={() => act("cancel", t.id)}><UiIcon name="trash" /></Button>
                  </div>}
                </article>;
              })}
            </div>
          </section>
          <Accordion className="hub-records" icon="case" label="Episódios">
            <div className="hub-records-body">
              {loaded && !active && !episodeOpen && (
                <Button disabled={status !== "ready" || busy} onClick={() => editEpisode(true)}>
                  <UiIcon name="plus" /> Iniciar episódio
                </Button>
              )}
              {episodeOpen && editor}
              {loaded && !episodes.length && !episodeOpen && <p className="hub-empty">Nenhum episódio registrado.</p>}
              {episodeContent}
            </div>
          </Accordion>
        </div>
      </div>
    </section>
  );
}
