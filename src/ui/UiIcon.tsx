import type { ReactNode } from "react";

type Name = "keyboard" | "activity" | "download" | "backup" | "chevron" | "expand" | "logout" | "settings" | "pencil" | "shield" | "trash" | "plus" | "copy" | "arrow-right" | "eye" | "eye-off" | "network" | "check" | "zap" | "lock" | "unlock" | "car-front" | "case" | "chip" | "users";
const paths: Record<Name, ReactNode> = {
  "car-front": <><path d="M5 11 7 5h10l2 6M4 11h16v8H4zM4 16h16M7 19v2m10-2v2"/><circle cx="7.5" cy="14" r="1"/><circle cx="16.5" cy="14" r="1"/></>,
  check: <path d="m5 12 4 4L19 6"/>,
  zap: <path d="m13 2-9 12h7l-1 8 10-12h-7z"/>,
  lock: <><rect x="5" y="10" width="14" height="11" rx="2"/><path d="M8 10V6a4 4 0 0 1 8 0v4M12 14v3"/></>,
  unlock: <><rect x="5" y="10" width="14" height="11" rx="2"/><path d="M8 10V6a4 4 0 0 1 7-2M12 14v3"/></>,
  case: <path d="M3 7h18v13H3zM8 7V4h8v3M3 12h18M8 11v3m8-3v3"/>,
  chip: <path d="M5 5h14v14H5zM9 9h6v6H9zM9 2v3m6-3v3M9 19v3m6-3v3M2 9h3m-3 6h3m14-6h3m-3 6h3"/>,
  users: <><circle cx="9" cy="8" r="4"/><path d="M2 20v-2l3-3h8l3 3v2M16 5a3 3 0 0 1 0 6m2 4h1l3 3v2"/></>,
  keyboard: <><rect x="2" y="5" width="20" height="14" rx="0"/><path d="M6 9h.01M10 9h.01M14 9h.01M18 9h.01M6 13h.01M10 13h.01M14 13h.01M18 13h.01M8 16h8"/></>,
  activity: <path d="M2 12h5l3-7 4 14 3-7h5"/>,
  download: <><path d="M12 3v12m-5-5 5 5 5-5M4 15v5h16v-5"/></>,
  backup: <><ellipse cx="12" cy="5" rx="8" ry="3"/><path d="M4 5v14c0 1.7 3.6 3 8 3s8-1.3 8-3V5M4 12c0 1.7 3.6 3 8 3s8-1.3 8-3"/></>,
  chevron: <path d="m9 6 6 6-6 6"/>,
  expand: <path d="M9 3H3v6m12-6h6v6M3 15v6h6m12-6v6h-6"/>,
  settings: <><path d="m12 2 2 3 3.5-.2 1.7 3.1-1.6 3.1 1.6 3.1-1.7 3.1-3.5-.2-2 3-2-3-3.5.2-1.7-3.1 1.6-3.1-1.6-3.1 1.7-3.1L10 5z"/><circle cx="12" cy="11" r="3"/></>,
  pencil: <path d="m4 16 12-12 4 4L8 20H4zM14 6l4 4"/>,
  shield: <><path d="M12 2 4 5v6c0 6 8 11 8 11s8-5 8-11V5z"/><path d="m9 12 2 2 4-4"/></>,
  trash: <><path d="M3 6h18M8 6V3h8v3M5 6l1 15h12l1-15M10 10v7m4-7v7"/></>,
  plus: <path d="M12 5v14M5 12h14"/>,
  copy: <><rect x="8" y="8" width="12" height="12" rx="0"/><path d="M16 8V4H4v12h4"/></>,
  "arrow-right": <path d="M4 12h16m-6-6 6 6-6 6"/>,
  eye: <><path d="M2 12s4-7 10-7 10 7 10 7-4 7-10 7-10-7-10-7Z"/><circle cx="12" cy="12" r="3"/></>,
  "eye-off": <><path d="m3 3 18 18M10.6 10.6a2 2 0 0 0 2.8 2.8M6.7 6.7C4 8.2 2 12 2 12s4 7 10 7c1.6 0 3-.5 4.3-1.2M10 5.2c.7-.1 1.3-.2 2-.2 6 0 10 7 10 7s-.8 1.5-2.2 3"/></>,
  network: <><rect x="3" y="3" width="7" height="7" rx="0"/><rect x="14" y="14" width="7" height="7" rx="0"/><path d="M10 6.5h7.5V14M6.5 10v7.5H14"/></>,
  logout: <path d="M10 17l5-5-5-5m5 5H3m10-9h7v18h-7"/>,
};

export function UiIcon({ name, className }: { name: Name; className?: string }) {
  return <svg className={className} aria-hidden="true" width="18" height="18" viewBox="0 0 24 24"
    fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">{paths[name]}</svg>;
}
