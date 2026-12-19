import { Children, isValidElement, useEffect, useLayoutEffect, useId, useRef, useState, type ComponentPropsWithoutRef, type ReactNode } from "react";
import { createPortal } from "react-dom";
import "./select.css";

type Option = { value: string; label: ReactNode; disabled: boolean; className?: string };
export function Select({ className = "", children, ...props }: ComponentPropsWithoutRef<"select">) {
  const native = useRef<HTMLSelectElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const menu = useRef<HTMLDivElement>(null);
  const id = useId();
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(0);
  const [position, setPosition] = useState({ left: 0, top: 0, width: 0, maxHeight: 280 });
  const [internal, setInternal] = useState(String(props.defaultValue ?? ""));
  const options: Option[] = [];
  Children.forEach(children, child => {
    if (isValidElement<{ value?: string | number; children?: ReactNode; disabled?: boolean; className?: string }>(child) && child.type === "option") {
      options.push({ value: String(child.props.value ?? child.props.children ?? ""), label: child.props.children, disabled: !!child.props.disabled, className: child.props.className });
    }
  });
  const value = String(props.value ?? internal);
  const selected = options.find(o => o.value === value) ?? options[0];
  function close(focus = false) { setOpen(false); if (focus) trigger.current?.focus(); }
  function show() {
    if (props.disabled || !trigger.current) return;
    const rect = trigger.current.getBoundingClientRect();
    const below = window.innerHeight - rect.bottom - 8;
    const above = rect.top - 8;
    const height = Math.min(280, Math.max(above, below), 280);
    const width = Math.min(Math.max(rect.width, 180), window.innerWidth - 16);
    setPosition({ left: Math.max(8, Math.min(rect.left, window.innerWidth - width - 8)), top: below >= height || below >= above ? rect.bottom + 4 : rect.top - height - 4, width, maxHeight: height });
    const index = options.findIndex(o => o.value === value && !o.disabled);
    setActive(index >= 0 ? index : options.findIndex(o => !o.disabled));
    setOpen(true);
  }
  useLayoutEffect(() => {
    if (!open || !menu.current || !trigger.current) return;
    const rect = trigger.current.getBoundingClientRect();
    const viewport = window.visualViewport;
    const topEdge = viewport?.offsetTop ?? 0;
    const bottomEdge = topEdge + (viewport?.height ?? window.innerHeight);
    const below = Math.max(0, bottomEdge - rect.bottom - 12);
    const above = Math.max(0, rect.top - topEdge - 12);
    const natural = menu.current.scrollHeight + 3;
    const height = Math.min(320, natural, Math.max(above, below));
    const top = below >= height || below >= above ? rect.bottom + 4 : rect.top - height - 4;
    setPosition(p => ({ ...p, top, maxHeight: height }));
  }, [open]);
  function choose(index: number) {
    const option = options[index];
    if (!option || option.disabled) return;
    if (native.current) {
      native.current.value = option.value;
      native.current.dispatchEvent(new Event("change", { bubbles: true }));
    }
    if (props.value === undefined) setInternal(option.value);
    close(true);
  }
  function move(delta: number) {
    if (!options.length) return;
    let next = active;
    for (let i = 0; i < options.length; i++) {
      next = (next + delta + options.length) % options.length;
      if (!options[next].disabled) { setActive(next); break; }
    }
  }
  useEffect(() => {
    if (!open) return;
    const outside = (e: PointerEvent) => { if (!trigger.current?.contains(e.target as Node) && !menu.current?.contains(e.target as Node)) close(); };
    const resize = () => close();
    const scroll = (e: Event) => { if (!menu.current?.contains(e.target as Node)) close(); };
    document.addEventListener("pointerdown", outside);
    window.addEventListener("resize", resize);
    window.addEventListener("scroll", scroll, true);
    return () => { document.removeEventListener("pointerdown", outside); window.removeEventListener("resize", resize); window.removeEventListener("scroll", scroll, true); };
  }, [open]);
  useEffect(() => { if (open) menu.current?.querySelector('[data-active="true"]')?.scrollIntoView({ block: "nearest" }); }, [open, active]);
  const portal = trigger.current?.closest("dialog") ?? document.body;
  return <span className={`ui-select-wrap ${className}`.trim()}>
    <select {...props} ref={native} id={id + "-native"} className="ui-select-native" tabIndex={-1} aria-hidden="true" onInvalid={() => trigger.current?.focus()}>{children}</select>
    <button ref={trigger} type="button" onPointerDown={e => e.stopPropagation()} className="ui-select-trigger" disabled={props.disabled} role="combobox" aria-label={props["aria-label"] ?? (typeof selected?.label === "string" ? selected.label : "Selecionar")} aria-expanded={open} aria-controls={open ? id : undefined} aria-activedescendant={open && active >= 0 ? id + "-" + active : undefined}
      onClick={e => { e.preventDefault(); open ? close() : show(); }}
      onKeyDown={e => {
        if (e.key === "Tab") { close(); return; }
        if (e.key === "Escape" && open) { e.preventDefault(); e.stopPropagation(); close(true); return; }
        if (["ArrowDown","ArrowUp","Enter"," "].includes(e.key)) { e.preventDefault(); if (!open) show(); else if (e.key === "Enter" || e.key === " ") choose(active); else move(e.key === "ArrowDown" ? 1 : -1); }
        else if (open && (e.key === "Home" || e.key === "End")) { e.preventDefault(); setActive(e.key === "Home" ? options.findIndex(o => !o.disabled) : options.map(o => !o.disabled).lastIndexOf(true)); }
        else if (open && e.key.length === 1 && !e.ctrlKey && !e.metaKey) { const index = options.findIndex(o => !o.disabled && String(o.label).toLocaleLowerCase().startsWith(e.key.toLocaleLowerCase())); if (index >= 0) setActive(index); }
      }}>
      <span className="ui-select-value">{selected?.label ?? "—"}</span><svg width="14" height="14" viewBox="0 0 16 16" fill="none" aria-hidden="true"><path d="m4 6 4 4 4-4" stroke="currentColor" strokeWidth="1.7"/></svg>
    </button>
    {open && createPortal(<div ref={menu} id={id} role="listbox" aria-label={props["aria-label"] ?? "Opções"} className="ui-select-menu" style={position}>
      {options.map((o,i) => <div key={i} id={id+"-"+i} role="option" aria-selected={o.value === value} aria-disabled={o.disabled} data-active={i === active} className={o.className} onPointerMove={() => !o.disabled && setActive(i)} onPointerDown={e => e.preventDefault()} onClick={() => choose(i)}><span>{o.label}</span>{o.value === value && !o.disabled && <span aria-hidden="true">✓</span>}</div>)}
    </div>, portal)}
  </span>;
}
