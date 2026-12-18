import "./workbench-toolbar.css";
import { InstallApp } from "./InstallApp";
import { useEffect, useState } from "react";
import type { Store } from "./useSheets";
import { Panel } from "./Panel";
import { persist, read } from "./local";
import { GameBackup } from "./RecoveryTools";
const version = document.querySelector<HTMLMetaElement>("meta[name=version]")
  ?.content;
const options = {
  dice: ["Dados", "Símbolos e números", "Símbolos", "Números"],
  motion: ["Animação", "Normal", "Rápida", "Instantânea"],
  density: ["Espaçamento", "Normal", "Compacto"],
  size: ["Texto", "Normal", "Ampliado", "Grande"],
  quiet: ["Avisos comuns", "Exibir", "Silenciar"],
  audio: ["Sons", "Desligados", "Minhas rolagens", "Toda a mesa"],
};
export function Workbench(
  { store, director, sync, blocked, onLeave, leaving }: {
    store: Store;
    director: boolean;
    sync: string;
    blocked: () => boolean;
    onLeave?: () => Promise<void>;
    leaving?: boolean;
  },
) {
  const [message, say] = useState("");
  const [activity, setActivity] = useState(0);
  const [highlight, setHighlight] = useState<"undo" | "redo" | null>(null);
  const [draftHistory, setDraftHistory] = useState({ undo: false, redo: false });
  useEffect(() => {
    const draftChange = (event: Event) => {
      const detail = (event as CustomEvent<{ undo: boolean; redo: boolean; highlight: "undo" | "redo" }>).detail;
      setDraftHistory(detail);
      setHighlight(detail.highlight);
      setActivity(n => n + 1);
    };
    window.addEventListener("mn-draft-history", draftChange);
    return () => window.removeEventListener("mn-draft-history", draftChange);
  }, []);
  useEffect(() => {
    const announce = () => {
      say("");
      setHighlight("undo");
      setActivity((n) => n + 1);
    };
    function shortcut(e: KeyboardEvent) {
      if (
        e.defaultPrevented || e.isComposing || !(e.ctrlKey || e.metaKey) ||
        e.altKey || !["z", "y"].includes(e.key.toLowerCase()) ||
        document.querySelector("dialog[open]") ||
        window.getSelection()?.toString() ||
        (e.target instanceof Element &&
          e.target.closest("input,textarea,select,[contenteditable=true]"))
      ) return;
      if (document.querySelector(".composer")?.getClientRects().length) return;
      e.preventDefault();
      moveMobile(e.shiftKey || e.key.toLowerCase() === "y");
    }
    window.addEventListener("mn-structural", announce);
    window.addEventListener("keydown", shortcut);
    return () => {
      window.removeEventListener("mn-structural", announce);
      window.removeEventListener("keydown", shortcut);
    };
  }, [store]);
  useEffect(() => {
    if (!activity) return;
    const timer = setTimeout(() => {
      setActivity(0);
      setHighlight(null);
      say("");
    }, 4800);
    return () => clearTimeout(timer);
  }, [activity]);
  function moveMobile(redo: boolean) {
    if (document.querySelector(".composer")?.getClientRects().length) {
      window.dispatchEvent(new CustomEvent("mn-draft-undo", { detail: redo }));
    } else {
      const result = store.move(redo);
      say(result);
      if (result === "Alteração desfeita." || result === "Alteração refeita.") setHighlight(redo ? "undo" : "redo");
      else setHighlight(null);
    }
    setActivity((n) => n + 1);
  }
  const [open, toggle] = useState(false),
    [query, search] = useState(""),
    [update, offer] = useState(false);
  const key = "mn.settings." + store.scope;
  const [prefs, set] = useState(() =>
    read<Record<string, number>>(key, {}) || {}
  );
  useEffect(() => {
    const root = document.documentElement;
    for (const k of Object.keys(options)) {
      root.dataset[k] = String(prefs[k] ?? 0);
    }
    root.dataset.volume = String(prefs.volume ?? 60);
    persist(key, prefs);
    window.dispatchEvent(new Event("mn-preferences"));
    return () => {
      for (const k of [...Object.keys(options), "volume"]) {
        delete root.dataset[k];
      }
    };
  }, [prefs, key]);
  useEffect(() => {
    let last = 0;
    async function check() {
      if (document.hidden || Date.now() - last < 60000 || !navigator.onLine) {
        return;
      }
      last = Date.now();
      try {
        const res = await fetch(location.pathname, {
          cache: "no-store",
          credentials: "omit",
        });
        if (!res.ok) return;
        const v = new DOMParser().parseFromString(await res.text(), "text/html")
          .querySelector<HTMLMetaElement>("meta[name=version]")?.content;
        if (v && v !== version) offer(true);
      } catch { /* Offline */ }
    }
    const timer = setInterval(check, 300000);
    window.addEventListener("mn-sync", check);
    window.addEventListener("focus", check);
    const keys = (e: KeyboardEvent) => {
      if (
        e.isComposing || e.altKey || e.repeat || e.defaultPrevented ||
        document.querySelector("dialog[open]") ||
        (e.target instanceof Element &&
          e.target.closest("input,select,textarea,[contenteditable=true]")) ||
        window.getSelection()?.toString()
      ) return;
      const k = e.key.toLowerCase();
      if (e.ctrlKey || e.metaKey) {
        if (k === "k") {
          e.preventDefault();
          search("");
          toggle(true);
        }
        return;
      }
      if (!e.shiftKey && ["d", "h", "r"].includes(k)) {
        window.dispatchEvent(
          new Event(
            k === "d" ? "mn-dice" : k === "h" ? "mn-history" : "mn-repeat",
          ),
        );
      }
    };
    const audio = (e: Event) =>
      set((prev) => ({ ...prev, audio: (e as CustomEvent).detail }));
    window.addEventListener("mn-audio", audio);
    window.addEventListener("keydown", keys);
    return () => {
      clearInterval(timer);
      window.removeEventListener("mn-sync", check);
      window.removeEventListener("focus", check);
      window.removeEventListener("mn-audio", audio);
      window.removeEventListener("keydown", keys);
    };
  }, []);
  const actions: Record<string, () => void> = {
    "Rolador · D": () => window.dispatchEvent(new Event("mn-dice")),
    "Histórico · H": () => window.dispatchEvent(new Event("mn-history")),
    "Configuração anterior · R": () =>
      window.dispatchEvent(new Event("mn-repeat")),
    "Ressincronizar": () => window.dispatchEvent(new Event("mn-sync")),
  };
  const destinations: Record<string, () => void> = {};
  for (const button of Array.from(document.querySelectorAll<HTMLButtonElement>(".mesa-nav button:not(:disabled)"))) {
    destinations[button.innerText.trim()] = () => button.click();
  }
  if (document.fullscreenEnabled) {
    actions["Tela cheia"] = () =>
      void (document.fullscreenElement
        ? document.exitFullscreen()
        : document.documentElement.requestFullscreen()).catch(() => {});
  }
  const groups = [
    { title: "Ações", commands: actions },
    { title: "Navegação", commands: destinations },
  ].map(({ title, commands }) => ({
    title,
    entries: Object.entries(commands).filter(([label]) =>
      label.toLowerCase().includes(query.trim().toLowerCase())
    ),
  })).filter(({ entries }) => entries.length);
  const status = sync || store.failed ? "Sem sincronização" : "Conectado";
  return (
    <>
      <button
        type="button"
        className="work-toggle"
        title={status + " · Configurações (Ctrl + K)"}
        aria-label="Configurações"
        aria-expanded={open}
        aria-haspopup="dialog"
        onClick={() => {
          search("");
          toggle(!open);
        }}
      >
        <svg aria-hidden="true" width="16" height="16" viewBox="0 0 24 24"
          fill="none" stroke="currentColor" strokeWidth="1.6">
          <path d="M12 2.5l2 3.2 3.7-.2 1.8 3.1-2 3.4 2 3.4-1.8 3.1-3.7-.2-2 3.2-2-3.2-3.7.2-1.8-3.1 2-3.4-2-3.4 1.8-3.1 3.7.2z" /><circle cx="12" cy="12" r="3" />
        </svg>
        {update && <span>Atualizar</span>}
        {(sync || store.failed) && <span aria-hidden="true" className="sync-indicator">!</span>}
      </button>
      <div className="header-undo" role="group" aria-label="Histórico de edição">
        {([false, true] as const).map(redo => {
          const label = redo ? "Refazer" : "Desfazer";
          const available = document.querySelector(".composer")?.getClientRects().length ? (redo ? draftHistory.redo : draftHistory.undo) : (redo ? store.future : store.history).length > 0;
          return <button key={label} type="button" aria-label={label}
            title={label + (redo ? " (Ctrl + Shift + Z)" : " (Ctrl + Z)")}
            data-available={available} data-highlight={available && highlight === (redo ? "redo" : "undo")}
            onClick={() => moveMobile(redo)}>
            <svg aria-hidden="true" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
              <path d={redo ? "m15 14 5-5-5-5M20 9H10a6 6 0 0 0 0 12h3" : "M9 14 4 9l5-5M4 9h10a6 6 0 0 1 0 12h-3"} />
            </svg>
          </button>;
        })}
        <small role="status" className="toolbar-status">{message}</small>
      </div>
      {open && (
        <Panel
          title="Configurações"
          modal={false}
          close={() => toggle(false)}
        >
          <div className="workbench command-library">
            <input
              type="search"
              aria-label="Filtrar comandos"
              placeholder="Filtrar comandos"
              value={query}
              onChange={(e) => search(e.target.value)}
            />
            {groups.map(({ title, entries }) => (
              <section key={title} aria-label={title} className="command-group">
                <h3>{title}</h3>
                <div className="action-grid">
                  {entries.map(([label, run]) => (
                    <button type="button" key={label} onClick={() => {
                      toggle(false);
                      requestAnimationFrame(run);
                    }}>{label}</button>
                  ))}
                </div>
              </section>
            ))}
            {!groups.length && <p role="status">Nenhum comando encontrado.</p>}
            <small>
              Ctrl ou ⌘ + K · Configurações / Z · Desfazer / Shift + Z · Refazer / S
              · Salvar cena / Esc · Fechar
            </small>
            <details>
              <summary>Preferências</summary>
              {Object.entries(options).map(([k, [label, ...choices]]) => (
                <label key={k}>
                  {label}
                  <select
                    value={prefs[k] ?? 0}
                    onChange={(e) =>
                      set({ ...prefs, [k]: +e.target.value })}
                  >
                    {choices.map((c, i) => (
                      <option key={i} value={i}>{c}</option>
                    ))}
                  </select>
                </label>
              ))}
              <label>
                Volume<input
                  type="range"
                  style={{
                    "--volume": (prefs.volume ?? 60) + "%",
                  } as React.CSSProperties}
                  value={prefs.volume ?? 60}
                  onChange={(e) => set({ ...prefs, volume: +e.target.value })}
                />
              </label>
              <InstallApp />
            </details>
            <h3>{director ? "Manutenção" : "Conexão"} · {version}</h3>
            <div>
              {sync || status} · Última sincronização {store.lastSync
                ? new Date(store.lastSync).toLocaleTimeString()
                : "pendente"}
            </div>
            {store.inProgress.size > 0 && (
              <p role="status">
                {Array.from(new Set(store.inProgress.values())).join(" · ")}
              </p>
            )}
            {update && (
              <button
                type="button"
                disabled={blocked() || !navigator.onLine}
                onClick={() => {
                  if (!blocked() && navigator.onLine) location.reload();
                }}
              >
                Atualização disponível · {blocked()
                  ? "Resolva as pendências"
                  : !navigator.onLine
                  ? "Aguardando conexão"
                  : "Recarregar"}
              </button>
            )}
            {director && (
              <>
                <details className="diagnostics">
                  <summary>Diagnóstico da mesa</summary>
                  <ul>
                    <li>
                      Rede · {navigator.onLine ? "disponível" : "offline"}
                    </li>
                    <li>
                      Fichas · {store.failed
                        ? "falha na sincronização"
                        : store.online
                        ? "sincronizadas"
                        : "aguardando dados"}
                    </li>
                    <li>{store.edits.size} alterações pendentes</li>
                    <li>{store.corrupt.size} registros locais ilegíveis</li>
                    {store.cacheFailed && (
                      <li>
                        Falha ao gravar no navegador. Exporte a versão local
                        antes de sair.
                      </li>
                    )}
                    <li>
                      Rolador offline · {navigator.serviceWorker?.controller
                        ? "ativo"
                        : "aguardando instalação"}
                    </li>
                  </ul>
                  <button
                    type="button"
                    onClick={() => window.dispatchEvent(new Event("mn-sync"))}
                  >
                    Sincronizar novamente
                  </button>
                </details>
                <button
                  type="button"
                  onClick={() => {
                    toggle(false);
                    document.querySelectorAll<HTMLButtonElement>(
                      ".mesa-nav button",
                    )[1]?.click();
                  }}
                >
                  Gerenciar acessos na equipe
                </button>
                <button
                  type="button"
                  onClick={() => {
                    toggle(false);
                    window.dispatchEvent(new Event("mn-dice"));
                  }}
                >
                  Abrir rolador de emergência
                </button>
                <GameBackup blocked={blocked} store={store} />
              </>
            )}
            {onLeave && <section className="settings-account"><h3>Conta</h3><button type="button" disabled={leaving} onClick={() => void onLeave()}>{leaving ? "Saindo…" : "Sair da mesa"}</button></section>}
          </div>
        </Panel>
      )}
    </>
  );
}
