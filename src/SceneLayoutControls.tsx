import { useEffect, useRef, type PointerEvent } from "react";
import { Button } from "./ui/Button";
import type { DropSide } from "./sceneLayout";

type Target = { key: string; side: DropSide; insertionScope: "local" | "row" };
type Zone = { key: string; rect: DOMRect; row: string };

// Only the grip captures pointers. The board stays still during targeting.
export function LayoutGrip({ id, label, order, move }: {
  id: string; label: string; order: string[];
  move: (target: string, side: DropSide, scope?: "local" | "row") => void;
}) {
  const startRoot = useRef({x:0,y:0});
  const candidate = useRef<Target | null>(null);
  const zones = useRef<Zone[]>([]);
  const rowMarker = useRef<HTMLElement | null>(null);
  const preview = useRef<HTMLElement | null>(null);
  const origin = useRef<HTMLElement | null>(null);
  const clearPreview = () => {
    preview.current?.remove();
    preview.current = null;
    const root = origin.current?.closest<HTMLElement>(".scene-grid-custom");
    if (root) root.style.minHeight = "";
    origin.current?.removeAttribute("data-layout-dragging");
    origin.current = null;
  };
  const positionPreview = (x: number, y: number, snap?: {rect:DOMRect;side:DropSide}) => {
    if (snap) {
      const r = snap.rect;
      const horizontal = snap.side === "left" || snap.side === "right";
      const edge = snap.side === "left" ? r.left : snap.side === "right" ? r.right : snap.side === "above" ? r.top : r.bottom;
      const delta = edge - (horizontal ? x : y);
      const attraction = Math.max(-24, Math.min(24, delta * .07));
      if (horizontal) x += attraction; else y += attraction;
    }
    if (preview.current) {
      preview.current.style.left = Math.max(0, Math.min(x + 14, window.innerWidth - preview.current.offsetWidth - 8)) + "px";
      preview.current.style.top = Math.max(0, Math.min(y + 14, window.innerHeight - preview.current.offsetHeight - 8)) + "px";
    }
  };
  const clearTarget = () => {
    rowMarker.current?.remove(); rowMarker.current = null;
  };
  useEffect(() => () => {
    rowMarker.current?.remove();
    preview.current?.remove();
    const root = origin.current?.closest<HTMLElement>(".scene-grid-custom");
    if (root) root.style.minHeight = "";
    origin.current?.removeAttribute("data-layout-dragging");
  }, []);
  const finish = () => { clearTarget(); clearPreview(); candidate.current=null; zones.current=[]; };
  function targetAt(e: PointerEvent<HTMLButtonElement>) {
    const source = e.currentTarget.closest("[data-layout-card]");
    const root = source?.closest(".scene-grid-custom");
    if (!root) return null;
    const rootRect = root.getBoundingClientRect();
    const dx = startRoot.current.x - rootRect.left, dy = startRoot.current.y - rootRect.top;
    const adjusted = zones.current.map(z => ({...z,rect:new DOMRect(z.rect.x-dx,z.rect.y-dy,z.rect.width,z.rect.height)}));
    const bounds = root.getBoundingClientRect();
    const x = e.clientX, y = e.clientY;
    const options: (Zone & Target & { score: number })[] = [];
    for (const z of adjusted) {
      if (!order.includes(z.key)) continue;
      const r = z.rect;
      const add = (side:DropSide, insertionScope:"local"|"row", score:number) => {
        if (Number.isFinite(score)) options.push({...z,side,insertionScope: id.startsWith("divider:") || z.key.startsWith("divider:") ? "row" : insertionScope,score});
      };
      const inY = y >= r.top-12 && y <= r.bottom+12;
      const inX = x >= r.left-12 && x <= r.right+12;
      const horizontalReach = Math.max(32, Math.min(160,r.width*.45));
      if (inY && !id.startsWith("divider:") && !z.key.startsWith("divider:")) {
        if (x >= bounds.left-32 && x <= r.left+Math.min(56,r.width*.30)) add("left","local",Math.abs(x-r.left)+(x<r.left-horizontalReach?35:0));
        if (x <= bounds.right+32 && x >= r.right-Math.min(56,r.width*.30)) add("right","local",Math.abs(x-r.right)+(x>r.right+horizontalReach?35:0));
      }
      if (inX) {
        if (Math.abs(y-r.top)<=32) add("above","local",Math.abs(y-r.top));
        if (Math.abs(y-r.bottom)<=32) add("below","local",Math.abs(y-r.bottom));
      }
      const peers=adjusted.filter(p=>id.startsWith("divider:") ? p.row === z.row : Math.abs(p.rect.top-r.top)<8);
      const bottom=Math.max(r.bottom,...peers.map(p=>p.rect.bottom));
      if (x>=bounds.left && x<=bounds.right) {
        if (y<r.top-8 && y>=r.top-28) add("above","row",Math.abs(y-r.top)-8);
        if (y>bottom+8 && y<=bottom+28) add("below","row",Math.abs(y-bottom)-8);
      }
    }
    options.sort((a,b)=>a.score-b.score);
    const outer = options.filter(o => (o.side === "right" && x >= bounds.right-36 && Math.abs(o.rect.right-bounds.right)<24) || (o.side === "left" && x <= bounds.left+36 && Math.abs(o.rect.left-bounds.left)<24));
    if (outer.length) return outer[0];
    const best = options[0];
    const prior = candidate.current;
    const retained = prior && options.find(o=>o.key===prior.key && o.side===prior.side && o.insertionScope===prior.insertionScope);
    // A competing destination must be meaningfully closer before replacing the current one.
    return retained && (!best || retained.score <= best.score + 8) ? retained : best ?? null;
  }
  return <button type="button" className="scene-layout-grip" aria-label={"Mover " + label}
    title="Arraste ou use as setas para mover"
    onPointerDown={e => {
      if (!e.isPrimary || e.button !== 0) return;
      e.preventDefault();
      finish();
      e.currentTarget.setPointerCapture(e.pointerId);
      const source = e.currentTarget.closest<HTMLElement>("[data-layout-card]");
      if (!source) return;
      origin.current = source;
      const root = source.closest(".scene-grid-custom");
      const bounds = root?.getBoundingClientRect();
      startRoot.current = {x:bounds?.left ?? 0,y:bounds?.top ?? 0};
      if (root instanceof HTMLElement) root.style.minHeight = root.clientHeight + "px";
      zones.current = Array.from(root?.querySelectorAll<HTMLElement>("[data-layout-card]") ?? [])
        .filter(el => el !== source && el.getClientRects().length > 0)
        .map(target => {
          const block = target.closest<HTMLElement>("[data-recursive-block]") ?? target;
          return { key: target.dataset.layoutCard ?? "", row: block.dataset.layoutRow ?? "", rect: block.getBoundingClientRect() };
        });
      source.setAttribute("data-layout-dragging", "true");
      const ghost = document.createElement("div");
      ghost.className = "scene-layout-preview";
      ghost.setAttribute("aria-hidden", "true");
      const gripIcon = e.currentTarget.querySelector("svg")?.cloneNode(true);
      const name = document.createElement("strong");
      name.textContent = label;
      if (gripIcon) ghost.append(gripIcon);
      ghost.append(name);
      document.body.append(ghost);
      preview.current = ghost;
      positionPreview(e.clientX, e.clientY);
    }}
    onPointerMove={e => {
      if (!e.currentTarget.hasPointerCapture(e.pointerId) || !origin.current) return;
      const match = targetAt(e);
      positionPreview(e.clientX, e.clientY, match ?? undefined);
      candidate.current = match ? {key:match.key,side:match.side,insertionScope:match.insertionScope} : null;
      if (!match) { clearTarget(); return; }
      const root = origin.current.closest(".scene-grid-custom");
      if (root) {
        const bounds = root.getBoundingClientRect();
        const r = match.rect;
        const lateral = match.side === "left" || match.side === "right";
        const dy = startRoot.current.y - bounds.top;
        const peers = zones.current.filter(z => match.insertionScope === "row"
          ? z.row === match.row : Math.abs(z.rect.top-dy-r.top)<12)
          .map(z => ({top:z.rect.top-dy,bottom:z.rect.bottom-dy}));
        const full = match.insertionScope === "row" && !lateral;
        const edge = match.side === "above" ? Math.min(r.top,...peers.map(z=>z.top)) : Math.max(r.bottom,...peers.map(z=>z.bottom));
        // Reuse one marker throughout the gesture rather than replacing it per event.
        const marker = rowMarker.current ?? document.createElement("div");
        marker.className = "scene-layout-marker";
        marker.setAttribute("aria-hidden","true");
        Object.assign(marker.style,{
          left:(lateral ? (match.side==="left"?r.left:r.right)-2 : full?bounds.left:r.left)+"px",
          top:(lateral?r.top:full?edge:match.side==="above"?r.top:r.bottom)+"px",
          width:(lateral?4:full?bounds.width:r.width)+"px",
          height:(lateral?r.height:4)+"px",
        });
        if (!rowMarker.current) { document.body.append(marker); rowMarker.current = marker; }
      }
      // Keep the board stationary while choosing an insertion; the marker is the preview.
      // Apply the exact selected insertion only on release.
    }}
    onPointerUp={e => {
      if (!e.currentTarget.hasPointerCapture(e.pointerId)) return;
      const match = candidate.current;
      finish();
      e.currentTarget.releasePointerCapture(e.pointerId);
      if (match) move(match.key, match.side, match.insertionScope);
    }}
    onPointerCancel={finish} onLostPointerCapture={finish}
    onKeyDown={e => {
      if (e.key === "Escape") { e.preventDefault(); finish(); return; }
      const delta = ["ArrowUp", "ArrowLeft"].includes(e.key) ? -1
        : ["ArrowDown", "ArrowRight"].includes(e.key) ? 1 : 0;
      if (!delta) return;
      e.preventDefault();
      const target = order[order.indexOf(id) + delta];
      if (target) move(target, e.key === "ArrowUp" ? "above" : e.key === "ArrowDown" ? "below" : e.key === "ArrowLeft" ? "left" : "right");
    }}>
    <svg width="18" height="18" viewBox="0 0 18 18" fill="currentColor" aria-hidden="true">
      {[4, 9, 14].flatMap(y => [6, 12].map(x => <circle key={x + "/" + y} cx={x} cy={y} r="1.4" />))}
    </svg>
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
