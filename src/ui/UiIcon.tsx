import type { ReactNode } from "react";

type Name = "keyboard" | "activity" | "download" | "backup" | "chevron" | "expand" | "logout";
const paths: Record<Name, ReactNode> = {
  keyboard: <><rect x="2" y="5" width="20" height="14" rx="2"/><path d="M6 9h.01M10 9h.01M14 9h.01M18 9h.01M6 13h.01M10 13h.01M14 13h.01M18 13h.01M8 16h8"/></>,
  activity: <path d="M2 12h5l3-7 4 14 3-7h5"/>,
  download: <><path d="M12 3v12m-5-5 5 5 5-5M4 15v5h16v-5"/></>,
  backup: <><ellipse cx="12" cy="5" rx="8" ry="3"/><path d="M4 5v14c0 1.7 3.6 3 8 3s8-1.3 8-3V5M4 12c0 1.7 3.6 3 8 3s8-1.3 8-3"/></>,
  chevron: <path d="m9 6 6 6-6 6"/>,
  expand: <path d="M9 3H3v6m12-6h6v6M3 15v6h6m12-6v6h-6"/>,
  logout: <path d="M10 17l5-5-5-5m5 5H3m10-9h7v18h-7"/>,
};

export function UiIcon({ name, className }: { name: Name; className?: string }) {
  return <svg className={className} aria-hidden="true" width="18" height="18" viewBox="0 0 24 24"
    fill="none" stroke="currentColor" strokeWidth="1.65" strokeLinecap="round" strokeLinejoin="round">{paths[name]}</svg>;
}
