import { useEffect, useRef, type PointerEvent } from "react";
import { Button } from "./ui/Button";
import type { Columns } from "./sceneLayout";

export function LayoutWidth({ label, value, max, onChange }: {
  label: string; value: Columns; max: Columns; onChange: (value: Columns) => void;
}) {
  if (max === 1) return null;
  return <select className="scene-layout-width" aria-label={label} title={label}
    value={value} onChange={e => onChange(Number(e.currentTarget.value) as Columns)}>
    {Array.from({ length: max }, (_, i) => i + 1).map(n =>
      <option key={n} value={n}>{n} {n === 1 ? "coluna" : "colunas"}</option>)}
  </select>;
}

// Only the grip captures pointers. Card actions, selection and scrolling elsewhere
// keep their normal behavior; card drops are constrained to their own family.
export function LayoutGrip({ id, label, scope, order, move }: {
  id: string; label: string; scope: "family" | "card"; order: string[];
  move: (target: string) => void;
}) {
  const highlighted = useRef<HTMLElement | null>(null);
  const clearTarget = () => {
    highlighted.current?.removeAttribute("data-layout-drop");
    highlighted.current = null;
  };
  useEffect(() => () => highlighted.current?.removeAttribute("data-layout-drop"), []);
  function targetAt(e: PointerEvent<HTMLButtonElement>) {
    const selector = scope === "family" ? "[data-layout-family]" : "[data-layout-card]";
    const source = e.currentTarget.closest(selector);
    const target = document.elementFromPoint(e.clientX, e.clientY)?.closest<HTMLElement>(selector);
    const group = scope === "family" ? ".scene-grid-custom" : "[data-layout-family]";
    if (!source || !target || source === target ||
        source.closest(group) !== target.closest(group)) return null;
    const key = scope === "family" ? target.dataset.layoutFamily : target.dataset.layoutCard;
    return key && order.includes(key) ? { target, key } : null;
  }
  return <button type="button" className="scene-layout-grip" aria-label={"Mover " + label}
    title="Arraste ou use as setas para mover"
    onPointerDown={e => {
      if (!e.isPrimary || e.button !== 0) return;
      clearTarget();
      e.currentTarget.setPointerCapture(e.pointerId);
    }}
    onPointerMove={e => {
      if (!e.currentTarget.hasPointerCapture(e.pointerId)) return;
      const match = targetAt(e);
      if (highlighted.current === match?.target) return;
      clearTarget();
      if (match) {
        match.target.setAttribute("data-layout-drop", "true");
        highlighted.current = match.target;
      }
    }}
    onPointerUp={e => {
      if (!e.currentTarget.hasPointerCapture(e.pointerId)) return;
      const match = targetAt(e);
      clearTarget();
      e.currentTarget.releasePointerCapture(e.pointerId);
      if (match) move(match.key);
    }}
    onPointerCancel={clearTarget} onLostPointerCapture={clearTarget}
    onKeyDown={e => {
      const delta = ["ArrowUp", "ArrowLeft"].includes(e.key) ? -1
        : ["ArrowDown", "ArrowRight"].includes(e.key) ? 1 : 0;
      if (!delta) return;
      e.preventDefault();
      const target = order[order.indexOf(id) + delta];
      if (target) move(target);
    }}>
    <svg width="18" height="18" viewBox="0 0 18 18" fill="currentColor" aria-hidden="true">
      {[4, 9, 14].flatMap(y => [6, 12].map(x => <circle key={x + "/" + y} cx={x} cy={y} r="1.4" />))}
    </svg>
  </button>;
}

export function LayoutToolbar({ columns, setColumns, apply, cancel, reset }: {
  columns: Columns; setColumns: (value: Columns) => void;
  apply: () => void; cancel: () => void; reset: () => void;
}) {
  return <div className="scene-layout-toolbar" role="group" aria-label="Organização da cena">
    <div className="scene-layout-settings">
      <label>Colunas da cena <select value={columns} onChange={e => setColumns(Number(e.currentTarget.value) as Columns)}>
        {[1, 2, 3].map(n => <option key={n} value={n}>{n}</option>)}
      </select></label>
      <small>Arraste as alças ou use as setas do teclado.</small>
    </div>
    <div className="scene-layout-actions">
      <Button variant="ghost" onClick={reset}>Restaurar automático</Button>
      <Button variant="secondary" onClick={cancel}>Cancelar</Button>
      <Button variant="primary" onClick={apply}>Concluir</Button>
    </div>
  </div>;
}
