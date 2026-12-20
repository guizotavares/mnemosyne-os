import { useEffect, useLayoutEffect, useId, useRef, useState } from "react";
import { createPortal } from "react-dom";
import type { CSSProperties } from "react";
import "./modulePalette.css";

export const modulePalette = [
  ["Escarlate","#ff5268"], ["Laranja","#ff8a38"], ["Ouro","#ffc247"], ["Solar","#ffe66d"],
  ["Lima","#b5f34d"], ["Verde neon","#50e879"], ["Menta","#43f0bc"], ["Turquesa","#28d9d0"],
  ["Ciano","#40dfff"], ["Azul elétrico","#579bff"], ["Íris","#8582ff"], ["Violeta","#b49aef"],
  ["Orquídea","#cf76ff"], ["Fúcsia","#ff5bd1"], ["Rosa","#ff91b5"], ["Prata","#d8e3f4"],
] as const;


export function paletteStyle(value?: string): CSSProperties {
  if (!value || !/^#[0-9a-f]{6}$/i.test(value)) return {};
  return { "--color": value, "--mnemosyne-accent": value } as CSSProperties;
}

export function ModulePalette({ value, defaultColor, onChange, onReset, label = "Alterar cor" }: { label?: string; value?: string; defaultColor: string; onChange: (color: string) => void; onReset?: () => void }) {
  const current = /^#[0-9a-f]{6}$/i.test(value ?? "") ? value!.toLowerCase() : defaultColor.toLowerCase();
  const [open, setOpen] = useState(false);
  const [position, setPosition] = useState({ top: 0, left: 0 });
  const trigger = useRef<HTMLButtonElement>(null);
  const panel = useRef<HTMLDivElement>(null);
  const id = useId();
  function close() { setOpen(false); trigger.current?.focus(); }
  useLayoutEffect(() => {
    if (!open || !trigger.current || !panel.current) return;
    const anchor = trigger.current.getBoundingClientRect();
    const { width, height } = panel.current.getBoundingClientRect();
    const below = anchor.bottom + 6;
    setPosition({ left: Math.max(8, Math.min(anchor.right - width, window.innerWidth - width - 8)), top: Math.max(8, Math.min(below + height <= window.innerHeight - 8 ? below : anchor.top - height - 6, window.innerHeight - height - 8)) });
  }, [open]);
  useEffect(() => {
    if (!open) return;
    const outside = (event: PointerEvent) => {
      if (!panel.current?.contains(event.target as Node) && !trigger.current?.contains(event.target as Node)) setOpen(false);
    };
    const key = (event: KeyboardEvent) => { if (event.key === "Escape") { event.preventDefault(); event.stopPropagation(); setOpen(false); trigger.current?.focus(); } };
    // A scroll queued before opening can arrive after the panel is positioned.
    const anchor = trigger.current?.getBoundingClientRect();
    const dismiss = (event: Event) => {
      if (event.type === "scroll") {
        const rect = trigger.current?.getBoundingClientRect();
        if (rect && rect.top === anchor?.top && rect.left === anchor.left) return;
      }
      setOpen(false);
    };
    document.addEventListener("pointerdown", outside);
    document.addEventListener("keydown", key, true);
    window.addEventListener("resize", dismiss);
    window.addEventListener("scroll", dismiss, true);
    panel.current?.querySelector<HTMLButtonElement>("button")?.focus({ preventScroll: true });
    return () => {
      document.removeEventListener("pointerdown", outside);
      document.removeEventListener("keydown", key, true);
      window.removeEventListener("resize", dismiss);
      window.removeEventListener("scroll", dismiss, true);
    };
  }, [open]);
  return <>
    <button ref={trigger} type="button" className="ui-icon-button mn-palette-trigger" aria-label={label} title={label}
      aria-expanded={open} aria-controls={open ? id : undefined} aria-haspopup="dialog"
      style={paletteStyle(current)} onClick={() => {
        if (open) { close(); return; }
        setOpen(true);
      }}>
      <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M12 3a9 9 0 1 0 0 18h1.5a2 2 0 0 0 1.4-3.4 1.5 1.5 0 0 1 1.1-2.6H18a3 3 0 0 0 3-3c0-5-4-9-9-9Z"/><circle cx="7.5" cy="11" r=".8"/><circle cx="10" cy="7" r=".8"/><circle cx="15" cy="7" r=".8"/><circle cx="18" cy="11" r=".8"/></svg>
    </button>
    {open && createPortal(<div ref={panel} id={id} role="dialog" aria-label="Paleta Mnemosyne"
      className="mn-palette-popover" style={position}>
      <strong>Paleta Mnemosyne</strong>
      <div className="mn-palette-grid">
        {modulePalette.map(([name, color]) => <button key={color} type="button" aria-label={name} title={name} aria-pressed={color === current}
          className="mn-palette-swatch"
          onClick={() => { onChange(color); close(); }}>
          <span aria-hidden="true" className="mn-palette-chip" style={paletteStyle(color)}>{color === current ? "✓" : ""}</span>{name}
        </button>)}
      </div>
      <label className="mn-palette-custom">Cor personalizada
        <input type="color" aria-label="Cor personalizada" value={current} onChange={e => onChange(e.target.value)} />
      </label>
      <button type="button" onClick={() => { if (onReset) onReset(); else onChange(defaultColor); close(); }} className="mn-palette-reset">Restaurar padrão</button>
    </div>, trigger.current?.closest('dialog') ?? document.body)}
  </>;
}
