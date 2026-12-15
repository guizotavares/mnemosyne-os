import React, { useCallback, useEffect, useRef, useState } from "react";
import { db } from "./api";
import {
  available,
  can,
  type Die,
  type Face,
  groups,
  lose,
  NAMES,
  share,
  skulls,
  successes,
  summary,
} from "../supabase/functions/mesa/engine.ts";
import type {
  EventRow as Row,
  Params,
  Result,
} from "../supabase/functions/mesa/dice.ts";
import "./dice.css";
const faces = [
  "",
  "Caveira",
  "Alvo",
  "Triângulo",
  "Diamante",
  "Raio",
  "Estrela",
];
type RollerKind = "mnemosyne" | "d6" | "coin" | "roulette";
type CoinSide = "cara" | "coroa";
function SymbolFace({ face }: { face: Face }) {
  const shapes: Record<Face, React.ReactNode> = {
    1: (
      <>
        <path
          d="M8 15c0-7 5-12 12-12s12 5 12 12c0 4-2 7-5 10v5H13v-5c-3-3-5-6-5-10Z"
          fill="currentColor"
        />
        <path
          d="m13 15 5 2-2 5-4-2Zm14 0-5 2 2 5 4-2ZM17 24l3-4 3 4Z"
          fill="var(--face-bg,#0b0b12)"
        />
        <path
          d="M17 28v4m6-4v4"
          stroke="var(--face-bg,#0b0b12)"
          strokeWidth="2"
          strokeLinecap="round"
        />
      </>
    ),
    2: (
      <>
        <circle
          cx="20"
          cy="20"
          r="13"
          stroke="currentColor"
          strokeWidth="4"
          fill="none"
        />
        <circle cx="20" cy="20" r="4.5" fill="currentColor" />
        <path
          d="M20 3v6m0 28v-6M3 20h6m28 0h-6"
          stroke="currentColor"
          strokeWidth="2.6"
          strokeLinecap="round"
        />
      </>
    ),
    3: (
      <path
        d="M20 5 35 32H5Z"
        stroke="currentColor"
        strokeWidth="3.3"
        strokeLinejoin="round"
        fill="none"
      />
    ),
    4: (
      <>
        <path d="M20 3 36 20 20 37 4 20Z" fill="currentColor" />
        <path d="m20 12 8 8-8 8-8-8Z" fill="var(--face-bg,#0b0b12)" />
      </>
    ),
    5: <path d="M23 4 8 22h10l-1.5 13L32 18H22Z" fill="currentColor" />,
    6: (
      <path
        d="m20 3.5 4.6 9.5 10.4 1.5-7.5 7.3 1.8 10.4L20 27.6l-9.3 4.6 1.8-10.4L5 14.5l10.4-1.5Z"
        fill="currentColor"
      />
    ),
  };
  return <svg viewBox="0 0 40 40" aria-hidden="true">{shapes[face]}</svg>;
}

function Icon(
  { name }: {
    name:
      | "copy"
      | "history"
      | "reset"
      | "arrow"
      | "bolt"
      | "chevron"
      | "spark"
      | "die6"
      | "coin"
      | "roulette";
  },
) {
  const paths: Record<string, React.ReactNode> = {
    copy: (
      <>
        <rect x="8" y="8" width="12" height="12" rx="2" />
        <path d="M16 8V4H4v12h4" />
      </>
    ),
    history: (
      <>
        <path d="M4 12a8 8 0 1 1 2.8 6.1" />
        <path d="M4 6v6h6" />
        <path d="M12 8v4l3 2" />
      </>
    ),
    reset: <path d="M4 12a8 8 0 1 1 2.8 6.1M4 6v6h6" />,
    arrow: <path d="M5 12h14m-5-5 5 5-5 5" />,
    bolt: <path d="m13 2-8 11h6l-1 9 9-12h-6z" />,
    chevron: <path d="m7 10 5 5 5-5" />,
    spark: (
      <path d="M12 2v4m0 12v4M2 12h4m12 0h4m-3.5-6.5-2.8 2.8m-8.4 8.4-2.8 2.8m0-14 2.8 2.8m8.4 8.4 2.8 2.8" />
    ),
    die6: (
      <>
        <rect x="4" y="4" width="16" height="16" rx="4" />
        <circle cx="8" cy="8" r="1.2" fill="currentColor" stroke="none" />
        <circle cx="16" cy="8" r="1.2" fill="currentColor" stroke="none" />
        <circle cx="8" cy="12" r="1.2" fill="currentColor" stroke="none" />
        <circle cx="16" cy="12" r="1.2" fill="currentColor" stroke="none" />
        <circle cx="8" cy="16" r="1.2" fill="currentColor" stroke="none" />
        <circle cx="16" cy="16" r="1.2" fill="currentColor" stroke="none" />
      </>
    ),
    coin: (
      <>
        <circle cx="12" cy="12" r="8.5" />
        <circle cx="12" cy="12" r="5.2" />
        <path d="M12 6.8v10.4" />
      </>
    ),
    roulette: (
      <>
        <circle cx="12" cy="12" r="9" />
        <circle cx="12" cy="12" r="4" />
        <circle cx="12" cy="4.6" r="1.2" fill="currentColor" stroke="none" />
        <circle cx="18.1" cy="8.2" r="1.2" fill="currentColor" stroke="none" />
        <circle cx="18.1" cy="15.8" r="1.2" fill="currentColor" stroke="none" />
        <circle cx="12" cy="19.4" r="1.2" fill="currentColor" stroke="none" />
        <circle cx="5.9" cy="15.8" r="1.2" fill="currentColor" stroke="none" />
        <circle cx="5.9" cy="8.2" r="1.2" fill="currentColor" stroke="none" />
      </>
    ),
  };
  return (
    <svg
      className="icon"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.7"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      {paths[name]}
    </svg>
  );
}

function Tile(
  { die, matched, rolling, visual, numeric = false }: {
    die: Die;
    matched: boolean;
    rolling: boolean;
    visual?: Face;
    numeric?: boolean;
  },
) {
  const f = visual ?? die.face;
  return (
    <div
      data-die={die.id}
      className={`die ${matched ? "matched" : ""} ${die.lost ? "lost" : ""} ${
        f === 1 && !numeric ? "skull" : ""
      } ${rolling ? "spinning" : ""}`}
      role="img"
      aria-label={numeric
        ? `Dado ${f}`
        : `Dado ${f}: ${faces[f]}${die.lost ? ", perdido" : ""}`}
    >
      {numeric ? <span className="numeric-face">{f}</span> : (
        <>
          <SymbolFace face={f} />
          <span className="die-number">{f}</span>
        </>
      )}
    </div>
  );
}

function CoinWidget(
  { busy, side, waiting }: {
    busy: boolean;
    side: CoinSide | null;
    waiting?: boolean;
  },
) {
  return (
    <div className="coin-zone">
      <div
        className={`coin-widget ${busy ? "flipping" : ""} ${
          side === "coroa" ? "tails" : ""
        }`}
      >
        {waiting
          ? <span>…</span>
          : side === "coroa"
          ? <SymbolFace face={6} />
          : <Icon name="coin" />}
      </div>
    </div>
  );
}

const modes = {
  mnemosyne: "Mnemosyne",
  d6: "D6",
  coin: "Moeda",
  roulette: "Roleta",
};
const icons = {
  mnemosyne: "spark",
  d6: "die6",
  coin: "coin",
  roulette: "roulette",
} as const;
const stages: Record<string, string> = {
  ...modes,
  reroll: "Rerrolagem",
  free: "Gratuita",
  allin: "Tudo ou Nada",
  lose: "Perda",
};
function label(r: Result) {
  switch (r.kind) {
    case "mnemosyne":
      return summary(r.roll.dice) +
        (r.roll.bet ? " · −" + skulls(r.roll) + " Fôlego" : "");
    case "coin":
      return r.side === "cara" ? "Cara" : "Coroa";
    case "roulette":
      return r.failed ? "Falhou na Roleta" : "Sobreviveu";
    case "d6":
      return "Soma " + r.sum;
  }
}
function detail(r: Result) {
  switch (r.kind) {
    case "mnemosyne":
      return r.roll.dice.map((d) => d.lost ? "(" + d.face + ")" : d.face).join(
        " · ",
      );
    case "coin":
      return "";
    case "roulette":
      return (r.count === 1 ? "1 Bala Letal" : r.count + " Balas Letais") +
        " · " +
        (r.face ? "D6 " + r.face : "Falha automática");
    case "d6":
      return r.dice.join(" + ");
  }
}
function Drum(
  { r, delay = 0, spin = false }: {
    r: Extract<Result, { kind: "roulette" }>;
    delay?: number;
    spin?: boolean;
  },
) {
  const angle = (1 - (r.face ?? 1)) * 60;
  // Each marker travels around the center without rotating its own glyph.
  const positions = useRef<SVGGElement>(null);
  const point = (angle: number) => {
    const rad = angle * Math.PI / 180;
    return "translate(" + 66 * Math.sin(rad) + " " + (-66 * Math.cos(rad)) +
      ")";
  };
  React.useLayoutEffect(() => {
    if (!spin) return;
    const markers = Array.from(positions.current!.children);
    const start = performance.now() - delay;
    let frame = 0;
    function draw() {
      const t = Math.min(1, (performance.now() - start) / 5000);
      const a = angle - (1800 + angle) * (1 - t) ** 3;
      markers.forEach((el, i) =>
        el.setAttribute("transform", point(a + i * 60))
      );
      if (t < 1) frame = requestAnimationFrame(draw);
    }
    draw();
    return () => {
      cancelAnimationFrame(frame);
      markers.forEach((el, i) =>
        el.setAttribute("transform", point(angle + i * 60))
      );
    };
  }, [spin, angle, delay]);
  return (
    <svg
      className="wheel"
      viewBox="-110 -116 220 226"
      aria-label="Roleta da Morte"
    >
      <circle r="102" fill="#15121f" stroke="#716083" strokeWidth="2" />
      <g ref={positions}>
        {Array.from(
          { length: 6 },
          (_, i) => (
            <g key={i} transform={point(angle + i * 60)}>
              <circle
                r="25"
                fill={i < r.count ? "#822237" : "#272337"}
                stroke={i < r.count ? "#ff4057" : "#9682c1"}
                strokeWidth="2"
              />
              <text y="6" textAnchor="middle" fill="white" fontWeight="bold">
                {i + 1}
              </text>
            </g>
          ),
        )}
      </g>
      <circle r="30" fill="#201932" stroke="#a78bfa" />
      <path
        fill="#cbbaff"
        d="M0 -20 15 0 0 20 -15 0ZM-6 0 0 9 6 0 0 -9Z"
        fillRule="evenodd"
      />
      <path fill="#fff" d="M-10 -114H10L0 -93Z" />
    </svg>
  );
}
function Spin({ row, now, end }: { row: Row; now: number; end: () => void }) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [delay] = useState(() => Math.max(0, now - Date.parse(row.at)));
  const [skip, setSkip] = useState(() =>
    delay >= row.duration ||
    matchMedia("(prefers-reduced-motion: reduce)").matches || !row.duration
  );
  useEffect(() => {
    const d = dialog.current!;
    d.showModal();
    const timer = setTimeout(() => setSkip(true), row.duration - delay);
    return () => {
      clearTimeout(timer);
      d.close();
    };
  }, []);
  if (row.result.kind !== "roulette") return null;
  return (
    <dialog
      ref={dialog}
      className="theater"
      onCancel={(e) => {
        e.preventDefault();
        skip ? end() : setSkip(true);
      }}
    >
      <small>ROLETA DA MORTE</small>
      <h2>{row.author}</h2>
      <Drum r={row.result} delay={delay} spin={!skip} />
      <h2 aria-live="polite">{skip ? label(row.result) : "Girando…"}</h2>
      <p>
        {skip
          ? detail(row.result)
          : row.result.count === 1
          ? "1 Bala Letal"
          : row.result.count + " Balas Letais"}
      </p>
      <button onClick={() => skip ? end() : setSkip(true)}>
        {skip ? "Fechar" : "Ver resultado"}
      </button>
    </dialog>
  );
}
function Outcome(
  { row, choose, busy, delay }: {
    row: Row;
    choose?: (face: Face) => void;
    busy: boolean;
    delay: number;
  },
) {
  const r = row.result;
  const [offset] = useState(() => Math.max(0, delay));
  const [motion, animate] = useState(
    offset < row.duration &&
      !matchMedia("(prefers-reduced-motion: reduce)").matches,
  );
  useEffect(() => {
    const t = setTimeout(() => animate(false), row.duration - offset);
    return () => clearTimeout(t);
  }, []);
  const tile = (d: Die, matched = false) => (
    <Tile
      die={d}
      key={d.id}
      matched={matched}
      numeric={r.kind === "d6"}
      rolling={motion}
    />
  );
  return (
    <div
      className={motion ? "outcome reveal" : "outcome"}
      style={{ "--offset": -offset + "ms" } as React.CSSProperties}
    >
      <small>{row.author} · {stages[row.step]}</small>
      <h2>{label(r)}</h2>
      {r.kind === "coin" && <CoinWidget busy={motion} side={r.side} />}
      {r.kind === "roulette" && (
        <>
          <Drum r={r} />
          <div>{detail(r)}</div>
        </>
      )}
      {r.kind === "d6" && (
        <div className="tiles">
          {r.dice.map((face, id) => tile({ id, face, lost: false }))}
        </div>
      )}
      {r.kind === "mnemosyne" && (
        <>
          <div className="groups">
            {[...successes(r.roll.dice), ...groups(r.roll.dice, true)].map(
              (g) => {
                const lost = g.dice[0].lost;
                return (
                  <div key={g.face}>
                    <small>{lost ? "Perdido" : NAMES[g.level][0]}</small>
                    <div className="tiles">
                      {g.dice.map((d) => tile(d, !lost))}
                    </div>
                    {choose && !lost && r.roll.phase === "choose-loss" && (
                      <button
                        disabled={busy}
                        onClick={() => choose(g.face)}
                      >
                        Perder {g.face}
                      </button>
                    )}
                  </div>
                );
              },
            )}
            {!!available(r.roll.dice).length && (
              <div>
                <small>Livres</small>
                <div className="tiles">
                  {available(r.roll.dice).map((d) => tile(d))}
                </div>
              </div>
            )}
          </div>
          <div>{r.roll.message}</div>
        </>
      )}
    </div>
  );
}
// Only decorative faces. No client result or fixed wait before revealing a receipt.
function ThrowMotion(
  { params, previous }: { params: Params; previous: Row | null },
) {
  const [frame, tick] = useState(0);
  const reduce = matchMedia("(prefers-reduced-motion: reduce)").matches;
  useEffect(() => {
    if (reduce || params.step === "coin") return;
    const id = setInterval(() => tick((i) => i + 1), 88);
    return () => clearInterval(id);
  }, [reduce]);
  const keep = params.roll && previous?.result.kind === "mnemosyne"
    ? previous.result.roll
    : null;
  const dice = keep?.dice ??
    Array.from(
      { length: params.count ?? 0 },
      (_, id) => ({ id, face: 1 as Face, lost: false }),
    );
  const moving = new Set((keep ? available(dice) : dice).map((d) => d.id));
  return (
    <div className={"idle casting " + params.step} aria-hidden="true">
      {params.step === "coin"
        ? <CoinWidget waiting busy={!reduce} side={null} />
        : (
          <div className="tiles">
            {dice.map((d) =>
              moving.has(d.id) && reduce
                ? <div className="die" key={d.id}>·</div>
                : (
                  <Tile
                    key={d.id}
                    die={d}
                    matched={!moving.has(d.id)}
                    rolling={moving.has(d.id)}
                    numeric={params.step === "d6"}
                    visual={moving.has(d.id)
                      ? (1 + (frame * 5 + d.id * 7) % 6) as Face
                      : undefined}
                  />
                )
            )}
          </div>
        )}
    </div>
  );
}

type Packet = { request: string; params: Params; action: "roll" };
export function Roller({ bullets }: { bullets?: number }) {
  const dialog = useRef<HTMLDialogElement>(null),
    locked = useRef(false),
    clock = useRef(0),
    seen = useRef(0);
  const [history, toggleHistory] = useState(false);
  const [events, setEvents] = useState<Row[]>([]),
    [mine, setMine] = useState<Row | null>(null),
    [spin, setSpin] = useState<Row | null>(null);
  const [casting, cast] = useState<
    { params: Params; previous: Row | null } | null
  >(null);
  const [busy, setBusy] = useState(false),
    [ready, setReady] = useState(false),
    [more, setMore] = useState(false);
  const [error, fail] = useState(""),
    [retry, setRetry] = useState<Packet | null>(null);
  const [mode, select] = useState<RollerKind>("mnemosyne"),
    [count, setCount] = useState(5),
    [bet, setBet] = useState(false),
    [risk, setRisk] = useState(1);
  useEffect(() => {
    if (bullets !== undefined) setRisk(bullets);
  }, [bullets]);
  const [copy, setCopy] = useState(""),
    [manual, setManual] = useState(""),
    [view, inspect] = useState<Row | null>(null);
  const tabs = useRef<HTMLButtonElement[]>([]),
    hold = useRef<number>(0),
    long = useRef(false);
  const top = useRef(-1),
    last = useRef(0),
    snapshotHead = useRef(-1),
    oldest = useRef<number | null>(null);
  const [offline, setOffline] = useState(!navigator.onLine);
  const [feedError, setFeedError] = useState(false);
  const [pageError, setPageError] = useState(false);
  const [paging, setPaging] = useState(false);
  const now = () => Date.now() + clock.current;
  const load = useCallback(async (before?: number) => {
    const t = Date.now();
    if (before) setPaging(true);
    const controller = new AbortController();
    const timer = window.setTimeout(() => controller.abort(), 12000);
    const { data, error } = await db!.rpc("roll_feed", {
      p_before: before ?? null,
    }).abortSignal(controller.signal);
    clearTimeout(timer);
    if (before) setPaging(false);
    if (before ? before !== oldest.current : t < last.current) return;
    if (error || !Array.isArray(data?.events)) {
      // The last confirmed roll stays playable. The server checks its
      // version before accepting any action, even during a feed outage.
      if (before) setPageError(true);
      else setFeedError(true);
      return;
    }
    const rows: Row[] = data.events;
    if (!before && (rows[0]?.seq ?? 0) < top.current) return;
    // A live notification can jump ahead of the previous snapshot. When
    // two pages no longer overlap, restart the cursor at the new page.
    const restart = !before && (snapshotHead.current < 0 ||
      (rows.length === 30 && rows[29].seq > snapshotHead.current));
    if (before || restart) setPageError(false);
    if (!before) {
      last.current = t;
      snapshotHead.current = rows[0]?.seq ?? 0;
      setFeedError(false);
      clock.current = Date.parse(data.now) - (t + Date.now()) / 2;
      const head: Row | null = data.mine;
      setMine((old) => old && old.seq > (head?.seq ?? 0) ? old : head);
      const s: Row | undefined = data.spin ??
        rows.find((x) => x.step === "roulette");
      if (s && s.seq > seen.current) {
        if (
          data.spin ||
          (top.current >= 0 && s.seq > top.current &&
            now() - Date.parse(s.at) < 8000) ||
          now() - Date.parse(s.at) < 1500
        ) setSpin(s);
        seen.current = s.seq;
      }
      top.current = rows[0]?.seq ?? 0;
      setReady(true);
    }
    setEvents((prev) => {
      const base = restart
        ? prev.filter((e) => e.seq > (rows[0]?.seq ?? 0))
        : prev;
      return [...new Map([...base, ...rows].map((e) => [e.seq, e])).values()]
        .sort((a, b) => b.seq - a.seq);
    });
    if (before || restart) {
      oldest.current = rows.at(-1)?.seq ?? null;
      setMore(rows.length === 30);
    }
  }, []);
  useEffect(() => {
    const refresh = () => void load();
    const ch = db!.channel("rolagens").on("postgres_changes", {
      schema: "public",
      table: "roll_events",
      event: "INSERT",
    }, ({ new: raw }) => {
      const e = raw as Row;
      setEvents((prev) =>
        prev.some((r) => r.id === e.id)
          ? prev
          : [e, ...prev].sort((a, b) => b.seq - a.seq)
      );
      if (e.step === "roulette" && e.seq > seen.current) {
        seen.current = e.seq;
        setSpin(e);
      }
      if (
        top.current < 0 || e.seq > top.current + 1 ||
        e.result.kind === "mnemosyne" && e.result.roll.phase === "choose-loss"
      ) refresh();
      top.current = Math.max(e.seq, top.current);
      void db!.auth.getSession().then(({ data }) => {
        if (data.session?.user.id === e.actor) {
          setMine((old) => old && old.seq >= e.seq ? old : e);
        }
      });
    }).subscribe((s) => {
      if (s === "SUBSCRIBED") refresh();
    });
    refresh();
    const tick = setInterval(() => {
      if (!document.hidden) refresh();
    }, 20000);
    const disconnected = () => setOffline(true);
    const connected = () => {
      setOffline(false);
      refresh();
    };
    window.addEventListener("offline", disconnected);
    window.addEventListener("online", connected);
    window.addEventListener("focus", refresh);
    return () => {
      clearInterval(tick);
      void db!.removeChannel(ch);
      window.removeEventListener("offline", disconnected);
      window.removeEventListener("online", connected);
      window.removeEventListener("focus", refresh);
    };
  }, [load]);
  const roll = mine?.result.kind === "mnemosyne" ? mine.result.roll : null;
  const pending = roll?.phase === "choose-loss",
    blocked = busy || !!retry || !ready || offline;
  useEffect(() => {
    if (!pending) return;
    select("mnemosyne");
    setCount((c) => Math.max(2, c));
    inspect(null);
    toggleHistory(false);
  }, [pending]);
  async function send(packet: Packet) {
    if (locked.current) return;
    locked.current = true;
    setBusy(true);
    cast({ params: packet.params, previous: mine });
    setManual("");
    fail("");
    inspect(null);
    try {
      const { error, data } = await db!.functions.invoke("mesa", {
        body: packet,
        timeout: 12000,
      });
      if (error) {
        const cause = await error.context?.json?.().catch(() => null);
        if (!cause || error.context.status >= 500) throw error;
        fail(cause.error || "Confira a sessão.");
        setRetry(null);
        void load();
      } else {
        const e: Row = data.event;
        if (e.step === "roulette" && e.seq > seen.current) {
          seen.current = e.seq;
          setSpin(e);
        }
        if (packet.params.step === "mnemosyne") setBet(false);
        setMine((old) => old && old.seq > e.seq ? old : e);
        setEvents((prev) =>
          [e, ...prev.filter((x) => x.id !== e.id)].sort((a, b) =>
            b.seq - a.seq
          )
        );
        setRetry(null);
      }
    } catch {
      setRetry(packet);
      fail("Sem confirmação. Consulte a mesma jogada.");
    } finally {
      cast(null);
      locked.current = false;
      setBusy(false);
    }
  }
  function run(step: string, fields: Partial<Params> = {}) {
    if (blocked) return;
    void send({
      action: "roll",
      request: crypto.randomUUID(),
      params: { step, expected: mine?.seq ?? 0, ...fields },
    });
  }
  const min = mode === "roulette" ? 0 : mode === "d6" ? 1 : 2,
    max = mode === "roulette" ? 6 : 9;
  const n = mode === "roulette" ? risk : count;
  function change(v: number) {
    (mode === "roulette" ? setRisk : setCount)(Math.max(min, Math.min(max, v)));
  }
  function next() {
    tabs.current[Object.keys(modes).indexOf(mode)]?.focus();
  }
  const latest = events[0],
    watch = !mine && latest?.result.kind === mode ? latest : null;
  const loss = casting?.params.step === "lose" &&
      casting.previous?.result.kind === "mnemosyne" && casting.params.face &&
      mine?.seq === casting.params.expected
    ? {
      ...casting.previous,
      step: "lose",
      duration: 0,
      result: {
        kind: "mnemosyne" as const,
        roll: lose(casting.previous.result.roll, casting.params.face),
      },
    }
    : null;
  const shown = loss ??
    (pending ? mine : view ?? (mine?.result.kind === mode ? mine : watch));
  async function clip(e: Row) {
    const r = e.result;
    const text = e.author + " · " + stages[e.step] + "\n" +
      (r.kind === "mnemosyne" ? share(r.roll) : label(r) + " " + detail(r));
    try {
      await navigator.clipboard.writeText(text);
      setCopy(e.id);
      setManual("");
    } catch {
      setManual(text);
    }
  }
  return (
    <>
      <button
        className="launch"
        aria-label="Abrir rolador"
        onClick={() => dialog.current!.showModal()}
      >
        <Icon name="die6" />Rolador
      </button>
      <dialog
        className={history ? "roller expanded" : "roller"}
        onClose={() => {
          toggleHistory(false);
          inspect(null);
        }}
        ref={dialog}
        aria-label="Rolador compartilhado"
      >
        <div className="rollerbar">
          <strong>
            MNEMOSYNE <span>/ DICE</span>
          </strong>
          <button
            className="history-arrow"
            aria-label={history ? "Fechar histórico" : "Abrir histórico"}
            title="Histórico da mesa"
            aria-controls="roll-history"
            aria-expanded={history}
            onClick={() => {
              toggleHistory(!history);
              dialog.current!.scrollTop = 0;
            }}
          >
            <Icon name="chevron" />
          </button>
          <button
            onClick={() => dialog.current!.close()}
            aria-label="Fechar rolador"
          >
            ×
          </button>
        </div>
        <div className="console">
          <div className="deck">
            <div className="modes">
              {(Object.keys(modes) as RollerKind[]).map((k, i) => (
                <button
                  key={k}
                  ref={(el) => {
                    tabs.current[i] = el!;
                  }}
                  aria-pressed={mode === k}
                  disabled={busy || pending}
                  onClick={() => {
                    select(k);
                    inspect(null);
                    if (k === "mnemosyne") setCount((c) => Math.max(2, c));
                  }}
                >
                  <Icon name={icons[k]} />
                  {modes[k]}
                </button>
              ))}
            </div>
            <div className="controls">
              {mode !== "coin" && (
                <div>
                  <small>
                    {mode === "roulette" ? "Balas Letais" : "Reserva · D6"}
                  </small>
                  <div className="counter">
                    <button
                      aria-label="Diminuir"
                      disabled={n <= min || busy || pending}
                      onClick={() => change(n - 1)}
                    >
                      −
                    </button>
                    <button
                      className="orb"
                      disabled={busy || pending}
                      onContextMenu={(e) => {
                        e.preventDefault();
                        if (!long.current) change(n - 1);
                      }}
                      onTouchStart={() => {
                        long.current = false;
                        hold.current = window.setTimeout(() => {
                          long.current = true;
                          next();
                        }, 420);
                      }}
                      onTouchEnd={() => clearTimeout(hold.current)}
                      onTouchCancel={() => clearTimeout(hold.current)}
                      onClick={(e) => {
                        if (e.shiftKey || long.current) next();
                        else change(n + 1);
                        long.current = false;
                      }}
                    >
                      {n}
                    </button>
                    <button
                      aria-label="Aumentar"
                      disabled={n >= max || busy || pending}
                      onClick={() => change(n + 1)}
                    >
                      +
                    </button>
                  </div>
                </div>
              )}
              {mode === "mnemosyne" && (
                <button
                  className="bet"
                  disabled={busy || pending}
                  aria-pressed={bet}
                  onClick={() => setBet(!bet)}
                >
                  <SymbolFace face={1} />Aposta
                </button>
              )}
              <button
                className="accent throw"
                disabled={blocked || pending}
                onClick={() =>
                  run(
                    mode,
                    mode === "coin"
                      ? {}
                      : mode === "mnemosyne"
                      ? { count, bet }
                      : { count: n },
                  )}
              >
                {mode === "roulette" ? "Girar" : "Rolar"}
              </button>
            </div>
            {offline && (
              <p role="status">Offline · jogadas pausadas até reconectar.</p>
            )}
            {!offline && feedError && (
              <div role="alert">
                Histórico sem conexão.{" "}
                <button onClick={() => void load()}>Atualizar histórico</button>
              </div>
            )}
            {error && <p role="alert">{error}</p>}
            {retry && (
              <button
                disabled={busy || offline}
                onClick={() => send(retry)}
              >
                Verificar jogada
              </button>
            )}
            {casting && casting.params.step !== "lose" &&
                casting.params.step !== "roulette"
              ? <ThrowMotion {...casting} />
              : shown
              ? (
                <Outcome
                  row={shown}
                  key={shown.id}
                  busy={blocked}
                  delay={shown.id === mine?.id && !view &&
                      now() - Date.parse(shown.at) < 2500
                    ? 0
                    : now() - Date.parse(shown.at)}
                  choose={shown.id === mine?.id
                    ? (face) => run("lose", { face, roll: mine!.roll_id })
                    : undefined}
                />
              )
              : (
                <div className="idle">
                  {mode === "roulette"
                    ? (
                      <Drum
                        r={{
                          kind: "roulette",
                          count: n,
                          face: null,
                          failed: false,
                        }}
                      />
                    )
                    : mode === "coin"
                    ? <CoinWidget busy={false} side={null} />
                    : ([2, 3, 4, 5, 6] as Face[]).map((f) => (
                      <SymbolFace key={f} face={f} />
                    ))}
                </div>
              )}
            {view && !pending
              ? (
                <button onClick={() => inspect(null)}>
                  Voltar à minha jogada
                </button>
              )
              : mode === "mnemosyne" && roll && (
                <div className="actions">
                  {(["reroll", "free", "allin"] as const).map((a) =>
                    can(roll, a) && (
                      <button
                        key={a}
                        disabled={blocked}
                        onClick={() => run(a, { roll: mine!.roll_id })}
                      >
                        {a === "reroll"
                          ? "Rerrolar"
                          : a === "free"
                          ? "Grátis"
                          : "Tudo ou Nada"}
                      </button>
                    )
                  )}
                </div>
              )}
          </div>
          <aside className="feed" id="roll-history" hidden={!history}>
            <h3>
              <Icon name="history" />Histórico da mesa
            </h3>
            {manual && (
              <textarea
                readOnly
                value={manual}
                aria-label="Resultado para copiar"
                onFocus={(e) => e.currentTarget.select()}
              />
            )}
            {!latest && ready && <small>Aguardando a primeira rolagem.</small>}
            {events.map((e) => (
              <div className="entry" key={e.id} data-seq={e.seq}>
                <button
                  disabled={pending || busy}
                  onClick={() => {
                    inspect(e);
                    toggleHistory(false);
                    dialog.current!.scrollTop = 0;
                  }}
                >
                  <small>
                    {e.author} · {stages[e.step]} ·{" "}
                    {new Date(e.at).toLocaleTimeString("pt-BR")}
                  </small>
                  <b>{label(e.result)}</b>
                  <small>{detail(e.result)}</small>
                </button>
                <button
                  aria-label="Copiar resultado"
                  onClick={() =>
                    clip(e)}
                >
                  {copy === e.id ? "✓" : <Icon name="copy" />}
                </button>
              </div>
            ))}
            {pageError && (
              <p role="alert">
                Não foi possível carregar jogadas anteriores. Tente novamente.
              </p>
            )}
            {more && events.length > 0 && (
              <button
                disabled={paging}
                onClick={() => {
                  if (oldest.current !== null) void load(oldest.current);
                }}
              >
                Mais antigas
              </button>
            )}
          </aside>
        </div>
      </dialog>
      {spin && (
        <Spin
          key={spin.id}
          row={spin}
          now={now()}
          end={() => setSpin(null)}
        />
      )}
    </>
  );
}
