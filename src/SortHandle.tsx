import { useRef } from "react";
export function ordered(keys: string[], order: string) {
  const list = new Set(order.split(",").filter((k) => keys.includes(k)));
  return [...new Set([...list, ...keys])];
}
export function SortHandle(
  { id, entries, save }: {
    id: string;
    entries: string[];
    save: (list: string[]) => void;
  },
) {
  const drag = useRef("");
  const pos = entries.indexOf(id);
  function move(to: number) {
    if (to < 0 || pos === to || to >= entries.length) return;
    const next = entries.slice();
    next.splice(pos, 1);
    next.splice(to, 0, id);
    save(next);
  }
  return (
    <span className="sort">
      <button
        type="button"
        title="Arrastar para mover"
        aria-label="Arrastar para mover"
        onPointerDown={(e) => {
          drag.current = "";
          e.currentTarget.setPointerCapture(e.pointerId);
        }}
        onPointerMove={(e) => {
          if (!e.currentTarget.hasPointerCapture(e.pointerId)) return;
          if (e.clientY > innerHeight - 60 || e.clientY < 60) {
            window.scrollBy(
              0,
              e.clientY < 60 ? -12 : 12,
            );
          }
          const target = document.elementFromPoint(e.clientX, e.clientY)
            ?.closest<HTMLElement>("[data-record]");
          drag.current = target?.dataset.record ?? "";
          e.currentTarget.style.color = entries.includes(drag.current)
            ? "var(--positive)"
            : "";
        }}
        onPointerUp={(e) => {
          e.currentTarget.style.color = "";
          move(entries.indexOf(drag.current));
        }}
        onKeyDown={(e) => {
          if (["ArrowUp", "ArrowDown"].includes(e.key)) {
            e.preventDefault();
            move(pos + (e.key === "ArrowDown" ? 1 : -1));
          }
        }}
      >
        ⠿
      </button>
      <button
        type="button"
        title="Mover para cima"
        aria-label="Mover para cima"
        disabled={!pos}
        onClick={() => move(pos - 1)}
      >
        ↑
      </button>
      <button
        type="button"
        title="Mover para baixo"
        aria-label="Mover para baixo"
        disabled={pos === entries.length - 1}
        onClick={() => move(pos + 1)}
      >
        ↓
      </button>
    </span>
  );
}
