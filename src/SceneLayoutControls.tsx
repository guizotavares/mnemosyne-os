import { useEffect, useRef, type PointerEvent } from "react";
import { Button } from "./ui/Button";
import type { Columns, DropSide } from "./sceneLayout";

export function LayoutWidth({ label, value, max, onChange }: {
  label: string; value: Columns; max: Columns; onChange: (value: Columns) => void;
}) {
  if (max === 1) return null;
  return <select className="scene-layout-width" aria-label={label} title={label}
    value={value} onChange={e => onChange(Number(e.currentTarget.value) as Columns)}>
    {Array.from({ length: max }, (_, i) => i + 1).map(n =>
      <option key={n} value={n}>{n === max ? "Largura total" : max === 2 ? "Metade" : n === 1 ? "1/3 da largura" : "2/3 da largura"}</option>)}
  </select>;
}

// Only the grip captures pointers. Card actions, selection and scrolling elsewhere
// keep their normal behavior; card drops are constrained to their own family.
export function LayoutGrip({ id, label, scope, order, move, hover }: {
  id: string; label: string; scope: "family" | "card"; order: string[];
  move: (target: string, side: DropSide) => void;
  hover?: (target?: string, side?: DropSide) => void;
}) {
  const candidate = useRef<{key:string;side:DropSide}|null>(null);
  const zones = useRef<{target:HTMLElement;key:string;rect:DOMRect}[]>([]);
  const highlighted = useRef<HTMLElement | null>(null);
  const rowMarker = useRef<HTMLElement | null>(null);
  const preview = useRef<HTMLElement | null>(null);
  const origin = useRef<HTMLElement | null>(null);
  const clearPreview = () => {
    preview.current?.remove();
    preview.current = null;
    origin.current?.removeAttribute("data-layout-dragging");
    origin.current = null;
  };
  const positionPreview = (x: number, y: number) => {
    if (preview.current) {
      preview.current.style.left = Math.max(0, Math.min(x + 14, window.innerWidth - preview.current.offsetWidth - 8)) + "px";
      preview.current.style.top = Math.max(0, Math.min(y + 14, window.innerHeight - preview.current.offsetHeight - 8)) + "px";
    }
  };
  const clearTarget = () => {
    rowMarker.current?.remove(); rowMarker.current = null;
    highlighted.current?.removeAttribute("data-layout-drop");
    highlighted.current = null;
  };
  useEffect(() => () => {
    rowMarker.current?.remove();
    highlighted.current?.removeAttribute("data-layout-drop");
    preview.current?.remove();
    origin.current?.removeAttribute("data-layout-dragging");
  }, []);
  const finish = () => { clearTarget(); clearPreview(); candidate.current=null; zones.current=[]; hover?.(); };
  function targetAt(e: PointerEvent<HTMLButtonElement>) {
    const selector = scope === "family" ? "[data-layout-family]" : "[data-layout-card]";
    const source = e.currentTarget.closest(selector);
    const zone = zones.current.filter(z => e.clientX >= z.rect.left - 24 && e.clientX <= z.rect.right + 24 && e.clientY >= z.rect.top - 64 && e.clientY <= z.rect.bottom + 18).sort((a,b) => { const distance = (r:DOMRect) => Math.hypot(Math.max(r.left-e.clientX,0,e.clientX-r.right),Math.max(r.top-e.clientY,0,e.clientY-r.bottom)); return distance(a.rect)-distance(b.rect); })[0];
    const target = zone?.target;
    const group = ".scene-grid-custom";
    if (!source || !target || source === target ||
        source.closest(group) !== target.closest(group)) return null;
    const key = scope === "family" ? target.dataset.layoutFamily : target.dataset.layoutCard;
    const rect = zone?.rect ?? target.getBoundingClientRect();
    const x = (e.clientX - rect.left) / Math.max(1, rect.width);
    const y = (e.clientY - rect.top) / Math.max(1, rect.height);
    const prior = candidate.current;
    const previous = prior && prior.key === key ? prior.side : undefined;
    const edge = Math.min(0.32, 48 / Math.max(1, rect.height));
    const side: DropSide = y < 0 ? "above" : y > 1 ? "below" : y < edge && x >= .15 && x <= .85 ? "above" : x < .28 ? "left" : x > .72 ? "right" : y > 1-edge ? "below" : previous ?? (x < .5 ? "left" : "right");
    return key && order.includes(key) ? { target, key, side } : null;
  }
  return <button type="button" className="scene-layout-grip" aria-label={"Mover " + label}
    title="Arraste ou use as setas para mover"
    onPointerDown={e => {
      if (!e.isPrimary || e.button !== 0) return;
      finish();
      e.currentTarget.setPointerCapture(e.pointerId);
      const source = e.currentTarget.closest<HTMLElement>(scope === "family" ? "[data-layout-family]" : "[data-layout-card]");
      if (!source) return;
      origin.current = source;
      const selector = scope === "family" ? "[data-layout-family]" : "[data-layout-card]";
      const root = source.closest(".scene-grid-custom");
      zones.current = Array.from(root?.querySelectorAll<HTMLElement>(selector) ?? []).filter(el=>el!==source).map(target=>({target,key:(scope==="family"?target.dataset.layoutFamily:target.dataset.layoutCard)??"",rect:target.getBoundingClientRect()}));
      source.setAttribute("data-layout-dragging", "true");
      const ghost = document.createElement("div");
      ghost.className = "scene-layout-preview";
      ghost.setAttribute("aria-hidden", "true");
      const gripIcon = e.currentTarget.querySelector("svg")?.cloneNode(true);
      ghost.style.display = "flex";
      ghost.style.alignItems = "center";
      ghost.style.gap = "10px";
      const name = document.createElement("strong");
      name.textContent = label;
      if (gripIcon) ghost.append(gripIcon);
      ghost.append(name);
      document.body.append(ghost);
      preview.current = ghost;
      positionPreview(e.clientX, e.clientY);
    }}
    onPointerMove={e => {
      if (!e.currentTarget.hasPointerCapture(e.pointerId)) return;
      positionPreview(e.clientX, e.clientY);
      const match = targetAt(e);
      candidate.current = match ? {key:match.key,side:match.side} : null;
      if (highlighted.current === match?.target && match?.target.dataset.layoutDrop === match?.side) return;
      clearTarget();
      if (match) {
        match.target.setAttribute("data-layout-drop", match.side);
        if (match.side === "above" || match.side === "below") {
          const root = match.target.closest(".scene-grid-custom");
          const zone = zones.current.find(z => z.key === match.key);
          if (root && zone) {
            const bounds = root.getBoundingClientRect();
            const row = zones.current.filter(z => Math.abs(z.rect.top - zone.rect.top) < 12);
            const edge = match.side === "above" ? Math.min(...row.map(z=>z.rect.top)) : Math.max(...row.map(z=>z.rect.bottom));
            const marker = document.createElement("div");
            marker.setAttribute("aria-hidden","true");
            Object.assign(marker.style,{position:"fixed",pointerEvents:"none",zIndex:"2147483646",left:bounds.left+"px",top:edge+"px",width:bounds.width+"px",height:"3px",background:"var(--ui-accent,#a58be8)"});
            document.body.append(marker); rowMarker.current=marker;
          }
        }
        highlighted.current = match.target;
      }
      hover?.(match?.key, match?.side);
    }}
    onPointerUp={e => {
      if (!e.currentTarget.hasPointerCapture(e.pointerId)) return;
      const match = candidate.current;
      finish();
      e.currentTarget.releasePointerCapture(e.pointerId);
      if (match) move(match.key, match.side);
    }}
    onPointerCancel={finish} onLostPointerCapture={finish}
    onKeyDown={e => {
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

export function LayoutToolbar({ apply, cancel, reset }: {
  apply: () => void; cancel: () => void; reset: () => void;
}) {
  return <div className="scene-layout-toolbar" role="group" aria-label="Organização da cena">
    <div className="scene-layout-settings">
      <small>Arraste os cartões para os lados ou para cima e para baixo.</small>
    </div>
    <div className="scene-layout-actions">
      <Button variant="ghost" onClick={reset}>Restaurar automático</Button>
      <Button variant="secondary" onClick={cancel}>Cancelar</Button>
      <Button variant="primary" onClick={apply}>Concluir</Button>
    </div>
  </div>;
}
