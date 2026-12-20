import { Portrait } from "./Icons";
import { historyItems } from "./rollHistory";
import { Button } from "./ui/Button";
import { Accordion } from "./ui/Accordion";
import { UiIcon } from "./ui/UiIcon";
import { usePending } from "./useAppLifecycle";
import { type Packet, pendingRoll } from "./rollRequests";
import { useLayerBack } from "./useLayerBack";
import { combination, Countdown, type Invitation, Picker, type PickRoll, testTitle, useFilters } from "./RollTools";
import type { Store } from "./useSheets";
import type { Member } from "./Team";
import { campaign, persist, read } from "./local";
import { FunctionRegion } from "@supabase/supabase-js";
import React, { useCallback, useEffect, useRef, useState } from "react";
import { db } from "./api";
import {
  available,
  better,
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
import { useRollSound } from "./useRollSound";
import { useRollSearch } from "./useRollSearch";
import { resolve } from "../supabase/functions/mesa/dice.ts";
type ReadyCall = {
  id: string;
  actor: string;
  author: string;
  amount: number;
  expires_at: string;
};

const faces = [
  "",
  "Caveira",
  "Duas setas",
  "Três balas",
  "Mira",
  "Estrela",
  "Cérebro chip",
];
const art: Record<Face, string> = {
  1: new URL("./dice/44.png", import.meta.url).href,
  2: new URL("./dice/2.png", import.meta.url).href,
  3: new URL("./dice/48.png", import.meta.url).href,
  4: new URL("./dice/39.png", import.meta.url).href,
  5: new URL("./dice/25.png", import.meta.url).href,
  6: new URL("./dice/21.png", import.meta.url).href,
};
type RollerKind = "mnemosyne" | "d6" | "coin" | "roulette";
type CoinSide = "cara" | "coroa";
function SymbolFace({ face }: { face: Face }) {
  return (
    <svg className="face-art" viewBox="0 0 512 512" aria-hidden="true">
      <image href={art[face]} width="512" height="512" />
    </svg>
  );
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
        {waiting && busy
          ? (
            <>
              <SymbolFace face={1} />
              <SymbolFace face={6} />
            </>
          )
          : waiting
          ? <span>…</span>
          : side === "coroa"
          ? <SymbolFace face={6} />
          : <SymbolFace face={1} />}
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
export function label(r: Result) {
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
function DiceLine(
  { title, values, tone = "", symbols = true, outcome }: {
    symbols?: boolean;
    title: string;
    values: number[];
    tone?: string;
    outcome?: boolean;
  },
) {
  return (
    <span className={"dice-line " + tone}>
      <span className="dice-line-label">{title}{outcome !== undefined && <span className={"step-feedback " + (outcome ? "positive" : "negative")} title={outcome ? "Resultado melhorado" : "Sem melhora"} aria-label={outcome ? "Sucesso" : "Falha"}>{outcome ? " ✓" : " ×"}</span>}</span>
      <span className="dice-line-faces">{values.map((v, i) => (
        <i key={i} title={symbols ? v + " · " + faces[v] : String(v)}>
          {symbols && <SymbolFace face={v as Face} />}
          {v}
        </i>
      ))}</span>
    </span>
  );
}
function Timeline({ steps }: { steps: Row[] }) {
  const result = steps.at(-1)!.result;
  if (result.kind !== "mnemosyne") return null;
  const roll = result.roll;

  return (
    <>
      {steps.map((x, i) =>
        x.result.kind === "mnemosyne" && x.step !== "lose" && (
          <DiceLine
            key={x.seq}
            title={x.step === "mnemosyne" ? "Rolagem" : stages[x.step]}
            outcome={i > 0 && ["reroll","free","allin"].includes(x.step) ? (() => { const previous = steps[i-1].result; return previous.kind === "mnemosyne" && x.result.kind === "mnemosyne" ? better(x.result.roll.dice, previous.roll.dice) : undefined; })() : undefined}
            values={x.result.roll.dice.map((d) => d.face).sort((a, b) => a - b)}
          />
        )
      )}
      <Breakdown result={result} />
      {roll.message && <small>{roll.message}</small>}
    </>
  );
}
export function Breakdown({ result }: { result: Result }) {
  if (result.kind === "coin") {
    return (
      <span className="coin-mini">
        <SymbolFace face={result.side === "cara" ? 1 : 6} />
      </span>
    );
  }
  if (result.kind === "d6") {
    return <DiceLine title="Rolagem" values={result.dice} symbols={false} />;
  }
  if (result.kind !== "mnemosyne") return null;
  const roll = result.roll, singles = available(roll.dice);
  return (
    <span className="breakdown">
      {[...successes(roll.dice), ...groups(roll.dice, true)].map((g) => {
        const lost = g.dice[0].lost;
        return (
          <DiceLine
            key={g.face}
            tone={lost ? "forfeit" : "win"}
            title={(lost ? "Perdeu · " : "") + NAMES[g.level]?.[0]}
            values={g.dice.map((d) => d.face)}
          />
        );
      })}
      {!!singles.length && (
        <DiceLine
          title="Sem sucesso"
          tone="miss"
          values={singles.map((d) => d.face)}
        />
      )}
    </span>
  );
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
function Spin(
  { row, now, end, spectator }: {
    spectator: boolean;
    row: Row;
    now: number;
    end: () => void;
  },
) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [delay] = useState(() => Math.max(0, now - Date.parse(row.at)));
  const [skip, setSkip] = useState(() =>
    delay >= row.duration ||
    matchMedia("(prefers-reduced-motion: reduce)").matches || !row.duration
  );
  useEffect(() => {
    const d = dialog.current!;
    // Another tab can be using the same account. Never steal focus outside
    // the terminal, including while a sheet editor is open.
    const floating = !document.querySelector(".roller[open]");
    const escape = (e: KeyboardEvent) => {
      if (e.key === "Escape" && !document.querySelector("dialog:modal")) end();
    };
    if (floating) {
      d.classList.add("floating");
      d.open = true;
      window.addEventListener("keydown", escape);
    } else d.showModal();
    const dismiss = floating || spectator
      ? window.setTimeout(end, Math.max(0, row.duration - delay) + 8000)
      : undefined;
    const timer = setTimeout(() => setSkip(true), row.duration - delay);
    return () => {
      clearTimeout(timer);
      clearTimeout(dismiss);
      window.removeEventListener("keydown", escape);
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
      {spectator && !skip && (
        <button type="button" onClick={end}>Dispensar</button>
      )}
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
      <button type="button" onClick={() => skip ? end() : setSkip(true)}>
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
  const [fresh] = useState(() =>
    offset < row.duration && document.documentElement.dataset.motion !== "2" &&
    !matchMedia("(prefers-reduced-motion: reduce)").matches
  );
  const [motion, animate] = useState(fresh);
  useEffect(() => {
    const t = setTimeout(
      () => animate(false),
      Math.min(row.duration - offset, r.kind === "coin" ? 220 : 140),
    );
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
      className={"outcome" + (motion ? " reveal" : "") +
        (fresh ? " arrival" : "")}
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
                  <div
                    key={g.face}
                    className="result-group"
                    data-level={lost ? undefined : g.level}
                  >
                    <small>{lost ? "Perdido" : NAMES[g.level][0]}</small>
                    <div className="tiles">
                      {g.dice.map((d) => tile(d, !lost))}
                    </div>
                    {choose && !lost && r.roll.phase === "choose-loss" && (
                      <button
                        type="button"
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
    const id = setInterval(() => tick((i) => (i + 1) % 6), 88);
    return () => clearInterval(id);
  }, [reduce, params.step]);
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
    <div className={"idle casting " + params.step}>
      {reduce && <small role="status">Confirmando jogada…</small>}
      {params.step === "coin"
        ? <CoinWidget waiting busy={!reduce} side={null} />
        : (
          <div className="tiles" aria-hidden="true">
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

export function Roller(
  { bullets, uid, director, sheets, people, own }: {
    sheets: Store;
    people: Member[];
    own: string | null;
    bullets?: number;
    uid: string;
    director: boolean;
  },
) {
  const [call, announce] = useState<ReadyCall | null>(null),
    [notices, setNotices] = useState<{ row: Row; until: number; leaving?: boolean }[]>([]),
    [contingency, local] = useState<Result>();
  const firstSeq = useRef<number | undefined>(undefined);
  const requestKey = "mn.roll." + campaign() + "." + uid + ".";
  function notify(row: Row | null) {
    if (!row) {
      setNotices([]);
      return;
    }
    if (
      row.step === "roulette" || Math.abs(Date.parse(row.at) - now()) > 20000 ||
      document.documentElement.dataset.quiet === "1"
    ) return;
    setNotices((list) =>
      [
        { row, until: Date.now() + 7000 },
        ...list.filter((x) => x.row.roll_id !== row.roll_id),
      ].map((item, i) => i >= 3 && !item.leaving ? { ...item, leaving: true, until: Date.now() + 240 } : item)
    );
  }
  const [ignored, ignore] = useState("");
  const opening = useRef(false);
  const noticeSeq = useRef(-1);
  useEffect(() => {
    if (!notices.length) return;
    const id = setTimeout(
      () =>
        setNotices((items) => items.flatMap(item => item.until > Date.now() ? [item] : item.leaving ? [] : [{ ...item, leaving: true, until: Date.now() + 240 }])),
      Math.max(1, Math.min(...notices.map(item => item.until)) - Date.now()),
    );
    return () => clearTimeout(id);
  }, [notices]);
  const dialog = useRef<HTMLDialogElement>(null),
    locked = useRef(false),
    clock = useRef(0),
    seen = useRef(0);
  const [history, toggleHistory] = useState(false);
  const [events, setEvents] = useState<Row[]>([]),
    [mine, setMine] = useState<Row | null>(null),
    [spin, setSpin] = useState<Row | null>(null);
  const [activeTests, allow] = useState<Invitation[]>([]);
  const [dismissed, dismiss] = useState<string[]>([]);
  const invite = activeTests.find(x => !x.event && !dismissed.includes(x.test.id));
  const resume = invite ?? activeTests[0];
  const openTest = (x: Invitation) => window.dispatchEvent(new CustomEvent("mn-collective", { detail: x.pick }));
  const [visible, opened] = useState(false);
  useLayerBack(visible, () => dialog.current?.close());
  useEffect(() => {
    const el = dialog.current!;
    const observer = new MutationObserver(() => opened(el.open));
    observer.observe(el, { attributes: true, attributeFilter: ["open"] });
    const tests = (e: Event) => {
      const next = (e as CustomEvent<Invitation[]>).detail;
      allow(next);
      dismiss(old => old.filter(id => next.some(x => x.test.id === id)));
    };
    window.addEventListener("mn-open-tests", tests);
    return () => {
      observer.disconnect();
      window.removeEventListener("mn-open-tests", tests);
    };
  }, []);
  const rerollable = !mine?.test_id || activeTests.some(x => x.test.id === mine.test_id);
  const sound = useRollSound(mine);
  const filters = useFilters(people, history, sheets.scope);
  const configKey = "mn.lastRoll." + sheets.scope;
  const [pick, configure] = useState<PickRoll>();
  const linked = activeTests.find(x => x.test.id === pick?.test);
  const expired = !!pick?.test && !linked;
  const combo = pick && combination(pick, sheets);
  useEffect(() => {
    if (combo && !pick?.manual) setCount(Math.min(9, Math.max(2, combo.total)));
  }, [combo?.total, pick?.id, pick?.i, pick?.skill, pick?.manual, pick?.test]);

  const [casting, cast] = useState<
    { params: Params; previous: Row | null } | null
  >(null);
  const [busy, setBusy] = useState(false),
    [ready, setReady] = useState(false),
    [more, setMore] = useState(false);
  const [error, fail] = useState(""),
    [retry, setRetry] = useState<Packet | null>(() =>
      pendingRoll(requestKey, uid)
    );
  usePending(sheets, "Rolagem sem confirmação", busy || !!retry);
  function complete(packet: Packet) {
    persist(requestKey + packet.request, undefined);
    setRetry(pendingRoll(requestKey, uid));
  }
  const [mode, select] = useState<RollerKind>("mnemosyne"),
    [count, setCount] = useState(5),
    [bet, setBet] = useState(false),
    [risk, setRisk] = useState(1);
  useEffect(() => {
    if (bullets !== undefined) setRisk(bullets);
  }, [bullets]);
  const [view, inspect] = useState<Row | null>(null);
  const tabs = useRef<HTMLButtonElement[]>([]),
    hold = useRef<number>(0),
    long = useRef(false);
  const top = useRef(-1),
    loadSerial = useRef(0),
    last = useRef(0),
    pageRequest = useRef<number | null>(null),
    snapshotHead = useRef(-1),
    oldest = useRef<number | null>(null);
  const [offline, setOffline] = useState(!navigator.onLine);
  const [feedError, setFeedError] = useState(false);
  const [pageError, setPageError] = useState(false);
  const [paging, setPaging] = useState(false);
  const now = () => Date.now() + clock.current;
  const load = useCallback(async (before?: number) => {
    const isPage = before !== undefined;
    if (isPage && (pageRequest.current !== null || before !== oldest.current)) return;
    const request = ++loadSerial.current;
    const t = Date.now();
    if (isPage) {
      pageRequest.current = request;
      setPaging(true);
    }
    const controller = new AbortController();
    const timer = window.setTimeout(() => controller.abort(), 12000);
    const stale = () => isPage ? before !== oldest.current : request < last.current;
    try {
      const { data, error } = await db!.rpc("roll_feed", {
        p_before: before ?? null,
      }).abortSignal(controller.signal);
      if (stale()) return;
      if (error || !Array.isArray(data?.events)) throw error ?? Error("Histórico indisponível");
      const rows: Row[] = data.events;
      if (!isPage && (rows[0]?.seq ?? 0) < top.current) return;
      // A live notification can jump ahead of the previous snapshot. When
      // two pages no longer overlap, restart the cursor at the new page.
      const restart = !isPage && (snapshotHead.current < 0 ||
        (rows.length === 30 && rows[29].seq > snapshotHead.current));
      if (isPage || restart) setPageError(false);
      if (!isPage) {
        announce(data.call ?? null);
        if (firstSeq.current === undefined) firstSeq.current = rows[0]?.seq ?? 0;
        else if (
          rows[0] && rows[0].seq > noticeSeq.current && rows[0].seq > top.current
        ) {
          rows.filter((r) => r.seq > Math.max(top.current, noticeSeq.current))
            .reverse().forEach(notify);
          noticeSeq.current = rows[0].seq;
        }
        last.current = request;
        snapshotHead.current = rows[0]?.seq ?? 0;
        setFeedError(false);
        clock.current = Date.parse(data.now) - (t + Date.now()) / 2;
        const head: Row | null = data.mine;
        setMine((old) => old && old.seq > (head?.seq ?? 0) ? old : head);
        const spin: Row | undefined = data.spin;
        if (spin && spin.seq > seen.current) {
          setSpin(spin);
          seen.current = spin.seq;
        }
        top.current = rows[0]?.seq ?? 0;
        setReady(true);
      }
      setEvents((prev) => {
        const base = restart
          ? prev.filter((e) => e.seq > (rows[0]?.seq ?? 0))
          : prev;
        return [
          ...new Map(
            [...base, ...(data.steps as Row[] ?? []), ...rows].map((
              e,
            ) => [e.seq, e]),
          ).values(),
        ]
          .sort((a, b) => b.seq - a.seq);
      });
      if (isPage || restart) {
        oldest.current = rows.at(-1)?.seq ?? null;
        setMore(rows.length === 30);
      }
    } catch {
      if (stale()) return;
      // Keep the last confirmed roll playable; the server verifies the
      // expected version before accepting any action.
      if (isPage) setPageError(true);
      else {
        last.current = request;
        setFeedError(true);
      }
    } finally {
      clearTimeout(timer);
      if (isPage && pageRequest.current === request) {
        pageRequest.current = null;
        setPaging(false);
      }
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
      if (
        e.seq > top.current && top.current >= 0 && e.seq > noticeSeq.current
      ) {
        if (e.actor !== uid) sound.table(e.result);
        notify(e);
        noticeSeq.current = e.seq;
      }
      // The event carries no call ID. A delayed event must not close a
      // different roulette call that the server has opened since then.
      setEvents((prev) =>
        prev.some((r) => r.id === e.id)
          ? prev
          : [e, ...prev].sort((a, b) => b.seq - a.seq)
      );
      if (
        e.step === "roulette" && e.seq > seen.current &&
        Date.parse(e.at) + e.duration > now()
      ) {
        seen.current = e.seq;
        setSpin(e);
      }
      if (
        top.current < 0 || e.seq > top.current + 1 || e.step === "roulette" ||
        e.result.kind === "mnemosyne" && e.result.roll.phase === "choose-loss"
      ) refresh();
      top.current = Math.max(e.seq, top.current);
      if (uid === e.actor) {
        setMine((old) => old && old.seq >= e.seq ? old : e);
      }
    }).on("postgres_changes", {
      schema: "public",
      table: "roulette_call",
      event: "*",
    }, refresh).subscribe((s) => {
      if (s === "SUBSCRIBED") refresh();
    });
    refresh();
    const tick = setInterval(() => {
      if (!document.hidden) refresh();
    }, 20000);
    const disconnected = () => setOffline(true);
    const connected = () => {
      setOffline(false);
    };
    window.addEventListener("offline", disconnected);
    window.addEventListener("online", connected);
    window.addEventListener("mn-sync", refresh);
    return () => {
      clearInterval(tick);
      void db!.removeChannel(ch);
      window.removeEventListener("offline", disconnected);
      window.removeEventListener("online", connected);
      window.removeEventListener("mn-sync", refresh);
    };
  }, [load, uid]);
  const search = useRollSearch(history, events, filters);
  const records = history ? historyItems(search.groups, filters.collectives, filters.criteria,
    filters.match, filters.active ? !!search.hasMore : more) : [];
  const heads = React.useMemo(() => {
    const latest = new Map<string, string>();
    for (const row of events) {
      if (!latest.has(row.actor)) latest.set(row.actor, row.id);
    }
    return latest;
  }, [events]);
  const roll = mine?.result.kind === "mnemosyne" ? mine.result.roll : null;
  const pending = roll?.phase === "choose-loss",
    blocked = busy || !!retry || !ready || offline;
  useEffect(() => {
    if (!pending) return;
    select("mnemosyne");
    setCount((c) => Math.max(2, c));
    inspect(null);
  }, [pending]);
  async function send(packet: Packet) {
    if (locked.current) return;
    locked.current = true;
    setBusy(true);
    const stored = persist(requestKey + packet.request, {
      packet,
      time: Date.now(),
    });
    cast({ params: packet.params, previous: mine });
    fail("");
    inspect(null);
    try {
      let confirmed: Row | null = null;
      if (retry?.request === packet.request) {
        const check = await db!.rpc("my_roll_receipt", {
          p_request: packet.request,
          p_params: packet.params,
        }).abortSignal(AbortSignal.timeout(12000));
        if (check.error) throw check.error;
        confirmed = check.data;
      }
      if (!confirmed && packet.context) {
        const { error } = await db!.rpc("session_action", {
          p_action: "plan",
          p_id: packet.request,
          p_data: packet.context,
        }).abortSignal(AbortSignal.timeout(12000));
        if (error) {
          if (["22023", "42501"].includes(error.code)) {
            complete(packet);
            sound.cancel();
            window.dispatchEvent(new Event("mn-tests"));
            fail("Participação indisponível. Atualize o teste.");
            return;
          }
          throw error;
        }
      }
      const { error, data } = confirmed
        ? { error: null, data: { event: confirmed } }
        : await db!.functions.invoke("mesa", {
          // Keep the Auth and database round trips local to this installation.
          region: window.MNEMOSYNE_CONFIG?.url ===
              "https://runrlqtrnaamjaxkcjap.supabase.co"
            ? FunctionRegion.UsWest2
            : FunctionRegion.Any,
          body: {
            action: "roll",
            request: packet.request,
            params: packet.params,
          },
          timeout: 12000,
        });
      if (error) {
        sound.cancel();
        const cause = await error.context?.json?.().catch(() => null);
        // Only a definitive rejection of this command may remove its journal.
        // Auth, throttling and gateway failures leave the receipt uncertain.
        if (![400, 409].includes(error.context?.status) ||
          typeof cause?.error !== "string") throw error;
        fail(cause.error || "Confira a sessão.");
        if (packet.context?.test || mine?.test_id) window.dispatchEvent(new Event("mn-tests"));
        complete(packet);
        void load();
      } else {
        const e: Row = data.event;
        if (e.step === "roulette") {
          announce((current) => current?.id === packet.request ? null : current);
          void load();
        }
        if (
          e.step === "roulette" && e.seq > seen.current &&
          Date.parse(e.at) + e.duration > now()
        ) {
          seen.current = e.seq;
          setSpin(e);
        }
        if (packet.params.step === "mnemosyne") {
          setBet(false);
          configure(current => current?.test && current.test === e.test_id
            ? { ...current, replaces: e.roll_id } : undefined);
        }
        if (["mnemosyne", "d6", "coin"].includes(packet.params.step)) {
          const x = packet.picker;
          persist(configKey, {
            ...packet.params,
            picker: x
              ? {
                id: x.id,
                i: x.i,
                skill: x.skill,
                manual: x.manual,
              }
              : undefined,
          });
        }
        if (e.test_id) window.dispatchEvent(new Event("mn-tests"));
        setMine((old) => old && old.seq > e.seq ? old : e);
        setEvents((prev) =>
          [e, ...prev.filter((x) => x.id !== e.id)].sort((a, b) =>
            b.seq - a.seq
          )
        );
        complete(packet);
      }
    } catch {
      sound.cancel();
      setRetry(packet);
      if (!stored) {
        fail("Não feche esta janela. Armazenamento local indisponível.");
      }
      if (stored) fail("Sem confirmação. Consulte a mesma jogada.");
    } finally {
      cast(null);
      locked.current = false;
      setBusy(false);
    }
  }
  function run(step: string, fields: Partial<Params> = {}) {
    if (blocked || locked.current) return;
    if (step !== "lose") sound.start();
    void send({
      action: "roll",
      request: crypto.randomUUID(),
      picker: step === "mnemosyne" ? pick : undefined,
      context: step === "mnemosyne" && pick && combo
        ? { test: pick.test, replaces: pick.replaces, label: combo.label }
        : undefined,
      params: { step, expected: mine?.seq ?? 0, ...fields },
    });
  }
  const min = mode === "roulette" ? 0 : mode === "d6" ? 1 : 2,
    max = mode === "roulette" ? 6 : 9;
  const n = mode === "roulette" ? risk : count;
  function change(v: number) {
    (mode === "roulette" ? setRisk : setCount)(Math.max(min, Math.min(max, v)));
  }
  const dial = async (amount: number, cancel = false) => {
    if (opening.current || busy || (!cancel && blocked)) return;
    opening.current = true;
    fail("");
    try {
      const res = await db!.rpc("roulette_ready", {
        p_id: cancel ? call!.id : crypto.randomUUID(),
        p_amount: amount,
        p_cancel: cancel,
      }).abortSignal(AbortSignal.timeout(12000));
      await load();
      if (res.error) {
        fail(
          res.error.code === "40001"
            ? res.error.message
            : "Não foi possível confirmar a chamada. Confira a mesa.",
        );
      }
    } catch {
      fail("Chamada sem confirmação. Confira a mesa antes de tentar novamente.");
      void load();
    } finally {
      opening.current = false;
    }
  };
  useEffect(() => {
    if (!call) return;
    const t = setTimeout(() => {
      announce(null);
      void load();
    }, Math.max(50, Date.parse(call.expires_at) - now() + 50));
    return () => clearTimeout(t);
  }, [call]);
  useEffect(() => {
    const show = () => {
      if (!dialog.current?.open) dialog.current?.showModal();
    };
    const fromSheet = (ev: Event) => {
      show();
      configure(undefined);
      select("roulette");
      setRisk((ev as CustomEvent).detail);
      inspect(null);
    };
    const past = () => {
      show();
      toggleHistory(true);
      notify(null);
    };
    const skill = (event: Event) => {
      const x = (event as CustomEvent<PickRoll>).detail;
      if (busy || pending || retry) {
        if (x?.test) show();
        return;
      }
      if (
        !x || !people.some((c) => c.id === x.id) || (!director && x.id !== own)
      ) return;
      if (x.test) {
        const entry = activeTests.find(a => a.test.id === x.test);
        if (!entry) return;
        const last = entry.event?.result;
        setCount(c => last?.kind === "mnemosyne" ? last.roll.dice.length : Math.max(2, c));
        setBet(last?.kind === "mnemosyne" && last.roll.bet);
        dismiss(old => old.includes(entry.test.id) ? old : [...old, entry.test.id]);
        fail("");
      }
      configure(x);
      select("mnemosyne");
      inspect(null);
      toggleHistory(false);
      show();
    };
    const repeat = () => {
      if (busy || pending) return;
      const prev = read<(Params & { picker?: PickRoll }) | null>(
        configKey,
        null,
      );
      if (!prev || !["mnemosyne", "coin", "d6"].includes(prev.step)) return;
      const saved = prev.picker;
      const usable = saved && prev.step === "mnemosyne" && people.some((p) =>
        p.id === saved.id && p.status !== "archived"
      ) && (director || saved.id === own) && Number.isInteger(saved.i) &&
        saved.i >= 0 && saved.i <= 4 && /^stat[0-4][1-4]$/.test(saved.skill);
      configure(
        usable
          ? {
            id: saved.id,
            i: saved.i,
            skill: saved.skill,
            manual: saved.manual,
          }
          : undefined,
      );
      select(prev.step as RollerKind);
      setCount(prev.count ?? 5);
      setBet(!!prev.bet);
      inspect(null);
      toggleHistory(false);
      show();
    };
    window.addEventListener("mn-collective", skill);
    window.addEventListener("mn-repeat", repeat);
    window.addEventListener("mn-history", past);
    window.addEventListener("mn-dice", show);
    window.addEventListener("mn-roulette", fromSheet);
    return () => {
      window.removeEventListener("mn-collective", skill);
      window.removeEventListener("mn-repeat", repeat);
      window.removeEventListener("mn-history", past);
      window.removeEventListener("mn-dice", show);
      window.removeEventListener("mn-roulette", fromSheet);
    };
  }, [busy, pending, people, activeTests, retry, own, director]);
  const callPanel = call && ignored !== call.id && (
    <div className="callbox" role="status">
      <b>Roleta da Morte · {call.author}</b>
      <span>{call.amount} / 6 balas letais</span>
      {uid === call.actor && (
        <button
          type="button"
          className="accent"
          disabled={blocked || pending}
          onClick={() =>
            void send({
              action: "roll",
              request: call.id,
              params: {
                step: "roulette",
                count: call.amount,
                expected: mine?.seq ?? 0,
              },
            })}
        >
          Girar
        </button>
      )}
      {uid === call.actor || director
        ? (
          <button
            type="button"
            disabled={busy}
            onClick={() => void dial(call.amount, true)}
          >
            Cancelar chamada
          </button>
        )
        : (
          <button
            type="button"
            onClick={() => ignore(call.id)}
          >
            Dispensar
          </button>
        )}
    </div>
  );
  function next() {
    tabs.current[Object.keys(modes).indexOf(mode)]?.focus();
  }
  function identity(id: string | null | undefined, name: string) {
    return <span className="roll-author">
      <Portrait value={id ? sheets.rows(id).portrait : null} fallback={name[0] || "?"} />
      <span>{name}</span>
    </span>;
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
  const inspected = view
    ? events.find((e) => e.roll_id === view.roll_id) ?? view
    : null;
  const currentTestRoll = mine && mine.roll_id === pick?.replaces ? mine : linked?.event;
  const shown = loss ?? (pending ? mine : inspected ?? (pick?.test
    ? currentTestRoll : mine?.result.kind === mode ? mine : watch));
  return (
    <>
      <div className="rollnotices">
        {callPanel}
        {invite && !visible && (
          <aside className="test-invite" aria-label="Convite para teste coletivo">
            <div className="test-status">
              <span><UiIcon name="users" /> Teste coletivo</span>
              <Countdown until={invite.deadline} />
              <Button variant="ghost" aria-label="Dispensar teste" onClick={() => dismiss(old => [...old, invite.test.id])}>×</Button>
            </div>
            <strong role="status">{invite.pick.name}</strong>
            {invite.test.description && <p className="test-description">{invite.test.description}</p>}
            <Button variant="primary" onClick={() => openTest(invite)}>Abrir rolador<UiIcon name="arrow-right" /></Button>
          </aside>)}
        {!dialog.current?.open &&
          notices.map(({ row: alertRow, leaving }) => (
            <div className="notice-row" data-leaving={!!leaving} key={alertRow.roll_id}>
              <button
                type="button"
                className="rollalert"
                role="status"
                onClick={() => {
                  if (!dialog.current?.open) {
                    dialog.current?.showModal();
                  }
                  inspect(alertRow);
                  window.dispatchEvent(
                    new CustomEvent("mn-show-roll", {
                      detail: alertRow.roll_id,
                    }),
                  );
                  toggleHistory(true);
                  notify(null);
                }}
              >
                <span className="roll-card-heading">{identity(alertRow.character_id, alertRow.author)}<b className="roll-card-result">{label(alertRow.result)}</b></span>
                <span className="roll-card-meta">{alertRow.test_id ? "Coletivo · " : ""}{alertRow.skill_label && alertRow.skill_label + " · "}{stages[alertRow.step]}</span>
                <Breakdown result={alertRow.result} />
              </button>
              <button
                type="button"
                aria-label="Dispensar aviso"
                onClick={() =>
                  setNotices((items) =>
                    items.map(i => i.row.roll_id === alertRow.roll_id && !i.leaving ? { ...i, leaving: true, until: Date.now() + 240 } : i)
                  )}
              >
                ×
              </button>
            </div>
          ))}
      </div>
      <button
        type="button"
        className="launch"
        data-collective={!!resume}
        aria-label={resume ? "Abrir rolador · teste coletivo ativo" : "Abrir rolador"}
        onClick={() => dialog.current!.showModal()}
      >
        <Icon name="die6" /><span>Dados</span>{resume && <span className="collective-indicator" aria-hidden="true" />}
      </button>
      <dialog
        className={history ? "roller expanded" : "roller"}
        onClose={() => {
          configure(undefined);
          toggleHistory(false);
          inspect(null);
        }}
        ref={dialog}
        aria-label={history ? "Histórico da mesa" : "Rolador compartilhado"}
      >
        <div className="rollerbar">
          <strong>
            MNEMOSYNE <span>{history ? "/ HISTÓRICO" : "/ DICE"}</span>
          </strong>
          <button
            type="button"
            className="sound-toggle"
            aria-label="Som das rolagens"
            aria-pressed={sound.enabled}
            title={sound.enabled
              ? "Silenciar rolagens"
              : "Ativar som das rolagens"}
            onClick={sound.toggle}
          >
            <svg
              className="icon"
              aria-hidden="true"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="1.7"
              strokeLinejoin="round"
              strokeLinecap="round"
            >
              <path d="M3 9h4l5-4v14l-5-4H3Z" />
              {sound.enabled
                ? <path d="M15.5 8a6 6 0 0 1 0 8M18.5 5a10 10 0 0 1 0 14" />
                : <path d="m16 10 5 5m0-5-5 5" />}
            </svg>
          </button>
          <button
            type="button"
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
            type="button"
            onClick={() => dialog.current!.close()}
            aria-label="Fechar rolador"
          >
            ×
          </button>
        </div>
        {callPanel}
        <div className="console">
          <div className="deck">
            {resume && !pick?.test && !pending && <Button className="test-switch" disabled={busy || !!retry}
              onClick={() => openTest(resume)}><UiIcon name="users" />{resume.pick.name}<Countdown until={resume.deadline} /></Button>}
            {!pick?.test && <div className="modes">
              {(Object.keys(modes) as RollerKind[]).map((k, i) => (
                <button
                  type="button"
                  key={k}
                  ref={(el) => {
                    tabs.current[i] = el!;
                  }}
                  aria-pressed={mode === k}
                  disabled={busy || pending}
                  onClick={() => {
                    configure(undefined);
                    select(k);
                    inspect(null);
                    if (k === "mnemosyne") setCount((c) => Math.max(2, c));
                  }}
                >
                  <Icon name={icons[k]} />
                  {modes[k]}
                </button>
              ))}
            </div>}
            {pick && mode === "mnemosyne" && (
              <fieldset className="roll-pick" disabled={busy || !!retry || pending}>
                {pick.test && <div className="test-status">
                  <span><UiIcon name="users" />Teste coletivo</span>
                  {linked ? <Countdown until={linked.deadline} /> : <span role="status">Tempo encerrado</span>}
                </div>}
                <Picker value={pick} set={configure} sheets={sheets} />
                {linked && pick.replaces && <small role="status">Resultado enviado. Refazer tudo substitui a jogada inteira.</small>}
              </fieldset>
            )}
            {combo && !pick?.manual && (combo.total < 2 || combo.total > 9) && (
              <small>
                {combo.total} dados · reserva ajustada ao limite de 2 a 9
              </small>
            )}
            <div className="controls">
              {mode !== "coin" && (
                <div>
                  <small>
                    {mode === "roulette" ? "Balas Letais" : "Reserva · D6"}
                  </small>
                  <div className="counter">
                    <button
                      type="button"
                      aria-label="Diminuir"
                      disabled={n <= min || busy || pending}
                      onClick={() => change(n - 1)}
                    >
                      −
                    </button>
                    <button
                      type="button"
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
                      type="button"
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
                  type="button"
                  className="bet"
                  disabled={busy || pending}
                  aria-pressed={bet}
                  onClick={() => setBet(!bet)}
                >
                  <SymbolFace face={1} />Aposta
                </button>
              )}
              <button
                type="button"
                className="accent throw"
                disabled={blocked || pending || expired || (mode === "roulette" && !!call)}
                onClick={() =>
                  mode === "roulette" ? void dial(n) : run(
                    mode,
                    mode === "coin"
                      ? {}
                      : mode === "mnemosyne"
                      ? { count, bet }
                      : { count: n },
                  )}
              >
                {mode === "roulette" ? "Chamar roleta" : pick?.replaces ? "Refazer tudo" : "Rolar"}
              </button>
            </div>
            {!pick?.test && (offline || feedError) && mode !== "roulette" && (
              <button
                type="button"
                onClick={() =>
                  local(resolve({
                    step: mode,
                    expected: 0,
                    ...(mode === "coin"
                      ? {}
                      : mode === "mnemosyne"
                      ? { count, bet }
                      : { count: n }),
                  }, null))}
              >
                Rolar localmente · sem registro
              </button>
            )}
            {contingency && (
              <div className="offline-result">
                <strong>LOCAL · fora do histórico</strong>
                <p>{label(contingency)} {detail(contingency)}</p>
                <Breakdown result={contingency} />
                {contingency.kind === "mnemosyne" && (
                  <p>{share(contingency.roll)}</p>
                )}
                <button type="button" onClick={() => local(undefined)}>
                  Descartar
                </button>
              </div>
            )}
            {offline && (
              <p role="status">Offline · jogadas pausadas até reconectar.</p>
            )}
            {!offline && feedError && (
              <div role="alert">
                Histórico sem conexão.{" "}
                <button type="button" onClick={() => void load()}>
                  Atualizar histórico
                </button>
              </div>
            )}
            {error && <p role="alert">{error}</p>}
            {retry && (
              <button
                type="button"
                disabled={busy || offline}
                onClick={() => send(retry)}
              >
                Verificar jogada
              </button>
            )}
            {loss && (
              <small role="status">
                Prévia · aguardando confirmação da perda
              </small>
            )}
            {casting && (mine?.seq ?? 0) <= casting.params.expected &&
                casting.params.step !== "lose" &&
                casting.params.step !== "roulette" &&
                document.documentElement.dataset.motion !== "2"
              ? <ThrowMotion {...casting} />
              : shown
              ? (
                <Outcome
                  row={shown}
                  key={shown.id}
                  busy={blocked}
                  delay={shown.seq <= (firstSeq.current ?? 0) || view
                    ? shown.duration
                    : shown.id === mine?.id && !view &&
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
                    : mode === "d6"
                    ? <Icon name="die6" />
                    : ([1, 2, 3, 4, 5, 6] as Face[]).map((f) => (
                      <SymbolFace key={f} face={f} />
                    ))}
                </div>
              )}
            {view && !pending
              ? (
                <button type="button" onClick={() => inspect(null)}>
                  Voltar à minha jogada
                </button>
              )
              : mode === "mnemosyne" && roll && shown?.id === mine?.id && (
                <div className="actions">
                  {(["reroll", "free", "allin"] as const).map((a) =>
                    rerollable && can(roll, a) && (
                      <button
                        type="button"
                        className={"act-" + a}
                        key={a}
                        disabled={blocked}
                        onClick={() => run(a, { roll: mine!.roll_id })}
                      >
                        <Icon name={a === "reroll" ? "reset" : "bolt"} />
                        {a === "reroll"
                          ? "Rerrolar"
                          : a === "free"
                          ? "Rerrolar grátis"
                          : "Tudo ou Nada"}
                      </button>
                    )
                  )}
                </div>
              )}
          </div>
          <aside className="feed" id="roll-history" hidden={!history}>
            <div className="history-heading"><h3><Icon name="history" />Histórico da mesa</h3>{filters.ui}</div>
            {history && error && (
              <p role="alert">
                {error} {retry && (
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => send(retry)}
                  >
                    Tentar novamente
                  </button>
                )}
              </p>
            )}
            {!latest && ready && !records.length && <small>Aguardando a primeira rolagem.</small>}
            {filters.sessionsFailed && <small role="status">Registros de testes indisponíveis. As rolagens continuam acessíveis.</small>}
            {search.loading && (
              <small role="status">Buscando no histórico…</small>
            )}
            {filters.active && !search.loading && !search.failed &&
              !records.length &&
              <small>Nenhum registro encontrado.</small>}
            {records.map((item) => {
              if (item.kind === "collective") {
                const { test, entries } = item;
                return <article className="entry collective-entry" key={"test:" + test.id}>
                  <div className="collective-entry-heading">
                    <span><UiIcon name="users" /> Teste coletivo</span>
                    <small>{new Date(test.ended!).toLocaleDateString("pt-BR", { day: "2-digit", month: "2-digit" })} · {new Date(test.ended!).toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit" })}</small>
                  </div>
                  {testTitle(test) !== "Teste livre" && <strong>{testTitle(test)}</strong>}
                  {test.description && <p>{test.description}</p>}
                  <small>Rolagens {test.entries.filter(e => e.event).length}/{test.entries.length} · {test.cancelled ? "Cancelado" : "Encerrado"}</small>
                  <div className="collective-entry-rows">
                    {entries.map(entry => {
                      const r = entry.event;
                      const name = people.find(p => p.id === entry.id)?.name ?? r?.author ?? "Participante";
                      return r ? <Accordion key={entry.id} label={<span className="test-score">
                        {identity(entry.id, name)}<b>{label(r.result)}</b>
                      </span>}>
                        <Breakdown result={r.result} />
                        <div className="test-attempts">
                          {[r.roll_id, ...(entry.previous ?? [])].map((id, i, attempts) => <Button key={id} variant="ghost" className="test-attempt-link"
                            title={i ? "Ver tentativa " + (attempts.length - i) : "Resultado e versões"}
                            onClick={() => window.dispatchEvent(new CustomEvent("mn-show-roll", { detail: id }))}>
                            <Icon name="history" />{i ? "Tentativa " + (attempts.length - i) : "Ver versões"}
                          </Button>)}
                        </div>
                      </Accordion> : <div key={entry.id} className="collective-entry-unrolled">{identity(entry.id, name)}<small>Não rolou</small></div>;
                    })}
                  </div>
                </article>;
              }
              const steps = item.steps;
              const e = steps.at(-1)!;
              const own = e.id === mine?.id;
              return (
                <article
                  className={"entry" +
                    (e.result.kind === "mnemosyne" &&
                        can(e.result.roll, "allin") &&
                        heads.get(e.actor) === e.id
                      ? " risk-now"
                      : "")}
                  key={e.roll_id}
                  data-seq={e.seq}
                >
                  <button
                    type="button"
                    disabled={pending || busy}
                    onClick={() => {
                      if (e.test_id !== pick?.test) configure(undefined);
                      inspect(own ? null : e);
                      select(e.result.kind);
                      toggleHistory(false);
                      dialog.current!.scrollTop = 0;
                    }}
                  >
                    <span className="roll-card-heading">{identity(e.character_id, e.author)}<b className="roll-card-result">{label(e.result)}</b></span>
                    <small className="roll-card-meta">
                      {e.test_id ? "Coletivo · " : ""}
                      {e.skill_label && e.skill_label + " · "}
                      {stages[e.step]} ·{" "}
                      {new Date(steps[0].at).toLocaleTimeString("pt-BR")}
                    </small>
                    {e.result.kind === "d6" || e.result.kind === "coin"
                      ? <Breakdown result={e.result} />
                      : e.result.kind !== "mnemosyne" && (
                        <small>{detail(e.result)}</small>
                      )}
                  </button>
                  {e.result.kind === "mnemosyne" && (
                    <div className="record-steps">
                      {history && <Timeline steps={steps} />}
                      {heads.get(e.actor) === e.id && (!e.test_id || activeTests.some(x => x.test.id === e.test_id)) && (() => { const roll = e.result.roll; const options = (["reroll","free","allin"] as const).filter(a => can(roll,a)); return <div className="history-options">{roll.phase === "choose-loss" ? "Pendente: escolher sucesso para perder" : options.length ? "Disponível: " + options.map(a => stages[a]).join(" · ") : "Sem ações restantes"}</div>; })()}
                      {own && pending &&
                        successes(e.result.roll.dice).map((g) => (
                          <button
                            key={g.face}
                            type="button"
                            disabled={blocked}
                            onClick={() =>
                              run("lose", { face: g.face, roll: e.roll_id })}
                          >
                            Perder {g.face}
                          </button>
                        ))}
                      {own && rerollable &&
                        (["reroll", "free", "allin"] as const).map((a) =>
                          e.result.kind === "mnemosyne" &&
                          can(e.result.roll, a) && (
                            <button
                              type="button"
                              className={"act-" + a}
                              key={a}
                              disabled={!own || blocked}
                              onClick={() => run(a, { roll: e.roll_id })}
                            >
                              {a === "free"
                                ? "Rerrolar grátis"
                                : a === "allin"
                                ? "Tudo ou Nada"
                                : "Rerrolar"}
                            </button>
                          )
                        )}
                    </div>
                  )}
                </article>
              );
            })}
            {(filters.active ? search.failed : pageError) && (
              <p role="alert">
                Não foi possível carregar jogadas anteriores. Tente novamente.
              </p>
            )}
            {(filters.active ? search.hasMore : more && events.length > 0) && (
              <button
                type="button"
                disabled={filters.active ? search.loading : paging}
                onClick={() => {
                  if (filters.active) search.more();
                  else if (oldest.current !== null) void load(oldest.current);
                }}
              >
                {filters.active && search.failed
                  ? "Tentar novamente"
                  : "Mais antigas"}
              </button>
            )}
          </aside>
        </div>
      </dialog>
      {spin && (
        <Spin
          key={spin.id}
          row={spin}
          spectator={spin.actor !== uid}
          now={now()}
          end={() => setSpin(null)}
        />
      )}
    </>
  );
}
