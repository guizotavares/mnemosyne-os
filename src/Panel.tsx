import { createPortal } from "react-dom";
import { useLayerBack } from "./useLayerBack";
import { type ReactNode, useLayoutEffect, useRef } from "react";
export function Panel(
  { title, children, close, modal = true, className = "" }: {
    title: string;
    modal?: boolean;
    className?: string;
    children: ReactNode;
    close: () => void;
  },
) {
  useLayerBack(true, close);
  const dialog = useRef<HTMLDialogElement>(null);
  useLayoutEffect(() => {
    const el = dialog.current!;
    if (modal) el.showModal();
    else {
      el.show();
      el.querySelector<HTMLElement>(".panelhead button")?.focus({ preventScroll: true });
    }
    return () => el.close();
  }, [modal]);
  const panel = (
    <dialog
      ref={dialog}
      className={`${modal ? "drawer" : "drawer utility-drawer"} ${className}`.trim()}
      onKeyDown={(e) => {
        if (!modal && e.key === "Escape") {
          e.stopPropagation();
          close();
        }
      }}
      aria-label={"Painel de " + title}
      onCancel={(e) => {
        e.preventDefault();
        if (document.activeElement instanceof HTMLInputElement) {
          document
            .activeElement.blur();
        }
        close();
      }}
    >
      <div className="panelhead">
        <h2>{title}</h2>
        <button type="button" aria-label="Fechar painel" onClick={close}>
          ×
        </button>
      </div>
      {children}
    </dialog>
  );
  return modal ? panel : createPortal(panel, document.body);
}
export function Pencil({ label, edit }: { label: string; edit: () => void }) {
  return (
    <button
      type="button"
      className="pencil"
      onClick={edit}
      aria-label={label}
      title={label}
    >
      <svg
        viewBox="0 0 24 24"
        width="17"
        height="17"
        aria-hidden="true"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.7"
      >
        <path d="M4 16 17 3l4 4L8 20l-5 1zM14 6l4 4M4 16l4 4" />
      </svg>
    </button>
  );
}
