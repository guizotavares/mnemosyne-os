import { useEffect, useId, useRef, useState } from "react";
import { createPortal } from "react-dom";
import type { CSSProperties } from "react";

export const modulePalette = [
  ["Lavanda", "#b49aef"], ["Violeta", "#a78bfa"], ["Roxo", "#c084fc"], ["Magenta", "#e879c5"],
  ["Rosa", "#f472b6"], ["Carmesim", "#fb7185"], ["Coral", "#fb927f"], ["Laranja", "#fbac70"],
  ["Âmbar", "#e8bc65"], ["Lima", "#b7d875"], ["Verde", "#72d69c"], ["Esmeralda", "#5dd3ad"],
  ["Turquesa", "#5dd5d1"], ["Ciano", "#67cbea"], ["Azul", "#82a9f5"], ["Prata", "#adb5ca"],
] as const;


export function paletteStyle(value?: string): CSSProperties {
  if (!value || !/^#[0-9a-f]{6}$/i.test(value)) return {};
  return { "--color": value, "--mnemosyne-accent": value } as CSSProperties;
}

export function ModulePalette({ value, onChange }: { value?: string; onChange: (color: string) => void }) {
  const current = /^#[0-9a-f]{6}$/i.test(value ?? "") ? value!.toLowerCase() : "#55dbc9";
  const [open, setOpen] = useState(false);
  const [position, setPosition] = useState({ top: 0, left: 0 });
  const trigger = useRef<HTMLButtonElement>(null);
  const panel = useRef<HTMLDivElement>(null);
  const id = useId();
  function close() { setOpen(false); trigger.current?.focus(); }
  useEffect(() => {
    if (!open) return;
    const outside = (event: PointerEvent) => {
      if (!panel.current?.contains(event.target as Node) && !trigger.current?.contains(event.target as Node)) setOpen(false);
    };
    const key = (event: KeyboardEvent) => { if (event.key === "Escape") { event.stopPropagation(); setOpen(false); trigger.current?.focus(); } };
    const dismiss = () => setOpen(false);
    document.addEventListener("pointerdown", outside);
    document.addEventListener("keydown", key);
    window.addEventListener("resize", dismiss);
    panel.current?.querySelector<HTMLButtonElement>("button")?.focus();
    return () => {
      document.removeEventListener("pointerdown", outside);
      document.removeEventListener("keydown", key);
      window.removeEventListener("resize", dismiss);
    };
  }, [open]);
  return <>
    <button ref={trigger} type="button" className="ui-icon-button" aria-label="Alterar cor" title="Alterar cor"
      aria-expanded={open} aria-controls={open ? id : undefined} aria-haspopup="dialog"
      style={{ color: current }} onClick={() => {
        if (open) { close(); return; }
        const rect = trigger.current!.getBoundingClientRect();
        setPosition({ left: Math.max(8, Math.min(rect.right - 300, window.innerWidth - 308)), top: Math.max(8, Math.min(rect.bottom + 6, window.innerHeight - 320)) });
        setOpen(true);
      }}>
      <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M12 3a9 9 0 1 0 0 18h1.5a2 2 0 0 0 1.4-3.4 1.5 1.5 0 0 1 1.1-2.6H18a3 3 0 0 0 3-3c0-5-4-9-9-9Z"/><circle cx="7.5" cy="11" r=".8"/><circle cx="10" cy="7" r=".8"/><circle cx="15" cy="7" r=".8"/><circle cx="18" cy="11" r=".8"/></svg>
    </button>
    {open && createPortal(<div ref={panel} id={id} role="dialog" aria-label="Paleta Mnemosyne"
      style={{ position: "fixed", ...position, zIndex: 10000, width: "min(300px, calc(100vw - 16px))", maxHeight: "calc(100vh - 16px)", overflow: "auto", boxSizing: "border-box", padding: 12, borderRadius: 8, border: "1px solid var(--ui-border, #454052)", background: "var(--ui-surface, #201d2a)", color: "var(--ui-text, #eeeaf4)", boxShadow: "0 8px 28px #0008" }}>
      <strong>Paleta Mnemosyne</strong>
      <div style={{ display: "grid", gridTemplateColumns: "repeat(4, minmax(0, 1fr))", gap: 8, marginTop: 10 }}>
        {modulePalette.map(([name, color]) => <button key={color} type="button" aria-label={name} title={name} aria-pressed={color === current}
          style={{ display: "grid", gap: 4, padding: 0, border: 0, background: "transparent", color: "inherit", fontSize: 10, cursor: "pointer" }}
          onClick={() => { onChange(color); close(); }}>
          <span style={{ background: color, color: "#181622", borderRadius: 4, height: 24, display: "grid", placeItems: "center" }}>{color === current ? "✓" : ""}</span>{name}
        </button>)}
      </div>
      <label style={{ display: "flex", alignItems: "center", gap: 8, marginTop: 10 }}>Cor personalizada
        <input type="color" aria-label="Cor personalizada" value={current} onChange={e => onChange(e.target.value)} />
      </label>
      <button type="button" onClick={() => { onChange("#55dbc9"); close(); }} style={{ marginTop: 8 }}>Restaurar padrão</button>
    </div>, document.body)}
  </>;
}
