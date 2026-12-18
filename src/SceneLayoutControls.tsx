import { useEffect, useRef, type PointerEvent, type ReactNode } from "react";
import { Button } from "./ui/Button";
import { markerBox, sceneDragTarget, type Match, type SceneDrop } from "./sceneDragTargets";

type Session = {
  pointer: number; x: number; y: number; root: HTMLElement; source: HTMLElement;
  active: boolean; preview?: HTMLElement; marker?: HTMLElement; match?: Match;
  clientX: number; clientY: number; frame?: number;
};

// Scroll the closest eligible container first, then the document if it is
// already at its boundary. Marker geometry is refreshed on every scroll step.
function scrollAtEdge(root: HTMLElement, y: number) {
  for (let el: HTMLElement | null = root; el; el = el.parentElement) {
    const documentRoot = el === document.scrollingElement;
    if (!documentRoot && !/(auto|scroll|overlay)/.test(getComputedStyle(el).overflowY)) continue;
    if (el.scrollHeight <= el.clientHeight) continue;
    const r = el.getBoundingClientRect();
    const top = documentRoot ? 0 : Math.max(0, r.top);
    const bottom = documentRoot ? window.innerHeight : Math.min(window.innerHeight, r.bottom);
    if (y < top - 8 || y > bottom + 8 || bottom <= top) continue;
    const edge = Math.min(48, (bottom - top) / 3);
    const speed = y < top + edge ? -Math.ceil((top + edge - y) / 4)
      : y > bottom - edge ? Math.ceil((y - bottom + edge) / 4) : 0;
    if (!speed) continue;
    const before = el.scrollTop;
    el.scrollTop += speed;
    if (el.scrollTop !== before) return true;
  }
  return false;
}

// One pointer interaction for cards, dividers and dock entries. No native HTML drag.
export function LayoutGrip({ id, label, order, drop, fromDock = false, disabled = false,
  className = "scene-layout-grip", click, children }: {
  id: string; label: string; order: string[];
  drop: (target: SceneDrop) => void;
  fromDock?: boolean; disabled?: boolean; className?: string; click?: () => void; children?: ReactNode;
}) {
  const session = useRef<Session | null>(null);
  const suppressClick = useRef(false);
  function finish() {
    const s = session.current;
    if (!s) return;
    if (s.frame !== undefined) cancelAnimationFrame(s.frame);
    s.marker?.remove();
    s.preview?.remove();
    s.source.removeAttribute("data-layout-dragging");
    session.current = null;
  }
  useEffect(() => {
    if (disabled) finish();
    return finish;
  }, [disabled]);

  function targetAt(s: Session) {
    const board = s.root.querySelector<HTMLElement>(".scene-grid-custom");
    if (!board) return;
    const zones = Array.from(board.querySelectorAll<HTMLElement>("[data-recursive-block]"))
      .filter(el => !el.hidden && el.getClientRects().length && order.includes(el.dataset.recursiveBlock ?? ""))
      .map(el => ({ key: el.dataset.recursiveBlock!, row: el.dataset.layoutRow ?? "", rect: el.getBoundingClientRect() }));
    return sceneDragTarget({ id, fromDock, x: s.clientX, y: s.clientY,
      board: board.getBoundingClientRect(), dock: s.root.querySelector("[data-layout-dock]")?.getBoundingClientRect(),
      zones, previous: s.match?.drop });
  }

  function activate(e: PointerEvent<HTMLButtonElement>, s: Session) {
    s.active = true;
    suppressClick.current = true;
    s.source.setAttribute("data-layout-dragging", "true");
    const ghost = document.createElement("div");
    ghost.className = "scene-layout-preview";
    ghost.setAttribute("aria-hidden", "true");
    const icon = (s.source.querySelector("[data-drag-icon]") ?? s.source.querySelector(".module-name .emblem") ?? e.currentTarget.querySelector("svg"))?.cloneNode(true);
    if (icon) ghost.append(icon);
    const name = document.createElement("strong");
    name.textContent = label;
    ghost.append(name);
    document.body.append(ghost);
    s.preview = ghost;
    // A long scene can be traversed without releasing the pointer. Only scroll
    // existing containers; never preview by mutating the layout tree.
    const tick = () => {
      if (session.current !== s) return;
      if (scrollAtEdge(s.root, s.clientY)) paint(s);
      s.frame = requestAnimationFrame(tick);
    };
    s.frame = requestAnimationFrame(tick);
  }
  function paint(s: Session) {
    s.match = targetAt(s);
    const ghost = s.preview!;
    ghost.style.left = Math.max(0, Math.min(s.clientX + 14, window.innerWidth - ghost.offsetWidth - 8)) + "px";
    ghost.style.top = Math.max(0, Math.min(s.clientY + 14, window.innerHeight - ghost.offsetHeight - 8)) + "px";
    if (!s.match) { s.marker?.remove(); s.marker = undefined; return; }
    const r = markerBox(s.match);
    const marker = s.marker ?? document.createElement("div");
    marker.className = "scene-layout-marker" + (s.match.drop.kind === "insert" ? "" : " scene-layout-zone-marker");
    marker.setAttribute("aria-hidden", "true");
    Object.assign(marker.style, { left: r.left + "px", top: r.top + "px", width: (r.right - r.left) + "px", height: (r.bottom - r.top) + "px" });
    if (!s.marker) { document.body.append(marker); s.marker = marker; }
  }
  function update(e: PointerEvent<HTMLButtonElement>, s: Session) {
    s.clientX = e.clientX;
    s.clientY = e.clientY;
    if (!s.active) {
      if (Math.hypot(s.clientX - s.x, s.clientY - s.y) < 5) return;
      activate(e, s);
    }
    paint(s);
  }
  const action = fromDock ? "Restaurar " : click ? "Guardar " : "Mover ";
  return <button type="button" className={className} data-scene-drag-handle disabled={disabled}
    aria-label={action + label}
    title={fromDock ? "Clique para restaurar ou arraste para posicionar" : click ? "Clique para guardar ou arraste para mover" : "Arraste ou use as setas para mover"}
    onClick={e => {
      if (suppressClick.current && e.detail !== 0) { suppressClick.current = false; e.preventDefault(); return; }
      click?.();
    }}
    onPointerDown={e => {
      if (disabled || !e.isPrimary || e.button !== 0) return;
      const root = e.currentTarget.closest<HTMLElement>(".projection");
      const source = fromDock ? e.currentTarget : e.currentTarget.closest<HTMLElement>("[data-layout-card]");
      if (!root || !source) return;
      finish();
      suppressClick.current = false;
      e.currentTarget.focus({ preventScroll: true });
      e.currentTarget.setPointerCapture(e.pointerId);
      session.current = { pointer: e.pointerId, x: e.clientX, y: e.clientY, root, source, active: false, clientX: e.clientX, clientY: e.clientY };
    }}
    onPointerMove={e => {
      const s = session.current;
      if (s?.pointer === e.pointerId) update(e, s);
    }}
    onPointerUp={e => {
      const s = session.current;
      if (!s || s.pointer !== e.pointerId) return;
      if (s.active) update(e, s);
      const match = s.match;
      finish();
      if (e.currentTarget.hasPointerCapture(e.pointerId)) e.currentTarget.releasePointerCapture(e.pointerId);
      if (match && !disabled) drop(match.drop);
    }}
    onPointerCancel={finish} onLostPointerCapture={finish} onBlur={finish}
    onKeyDown={e => {
      if (e.key === "Escape") {
        e.preventDefault();
        const pointer = session.current?.pointer;
        finish();
        if (pointer !== undefined && e.currentTarget.hasPointerCapture(pointer)) e.currentTarget.releasePointerCapture(pointer);
        return;
      }
      if (fromDock || click || disabled) return;
      const delta = ["ArrowUp", "ArrowLeft"].includes(e.key) ? -1 : ["ArrowDown", "ArrowRight"].includes(e.key) ? 1 : 0;
      if (!delta) return;
      e.preventDefault();
      const key = order[order.indexOf(id) + delta];
      if (key) drop({ kind: "insert", key, scope: "local", side: e.key === "ArrowUp" ? "above" : e.key === "ArrowDown" ? "below" : e.key === "ArrowLeft" ? "left" : "right" });
    }}>
    {children ?? <svg width="18" height="18" viewBox="0 0 18 18" fill="currentColor" aria-hidden="true">
      {[4, 9, 14].flatMap(y => [6, 12].map(x => <circle key={x + "/" + y} cx={x} cy={y} r="1.4" />))}
    </svg>}
  </button>;
}

export function LayoutToolbar({ apply, cancel, reset, add, undo, redo, canUndo, canRedo, busy = false }: {
  apply: () => void; cancel: () => void; reset: () => void; add: () => void;
  undo: () => void; redo: () => void; canUndo: boolean; canRedo: boolean; busy?: boolean;
}) {
  return <div className="scene-layout-toolbar" role="group" aria-label="Organização da cena" aria-busy={busy}>
    <div className="scene-layout-settings">
      <Button variant="secondary" onClick={add} disabled={busy}>+ Divisor</Button>
      <Button variant="ghost" onClick={undo} disabled={busy || !canUndo} title="Ctrl+Z">Desfazer</Button>
      <Button variant="ghost" onClick={redo} disabled={busy || !canRedo} title="Ctrl+Shift+Z">Refazer</Button>
    </div>
    <div className="scene-layout-actions">
      <Button variant="ghost" onClick={reset} disabled={busy}>Organizar automaticamente</Button>
      <Button variant="secondary" onClick={cancel} disabled={busy}>Cancelar</Button>
      <Button variant="primary" onClick={apply} disabled={busy}>{busy ? "Salvando…" : "Concluir"}</Button>
    </div>
  </div>;
}
