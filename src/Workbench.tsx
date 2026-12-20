import "./workbench-toolbar.css";
import "./settings.css";
import { InstallApp } from "./InstallApp";
import { useEffect, useState } from "react";
import type { Store } from "./useSheets";
import { Panel } from "./Panel";
import { persist, read } from "./local";
import { GameBackup } from "./RecoveryTools";
import { Accordion } from "./ui/Accordion";
import { Button } from "./ui/Button";
import { Select } from "./ui/Select";
import { UiIcon } from "./ui/UiIcon";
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
          toggle(!open);
        }}
      >
        <svg aria-hidden="true" width="16" height="16" viewBox="0 0 24 24"
          fill="none" stroke="currentColor" strokeWidth="1.6">
          <path d="M12 2.5l2 3.2 3.7-.2 1.8 3.1-2 3.4 2 3.4-1.8 3.1-3.7-.2-2 3.2-2-3.2-3.7.2-1.8-3.1 2-3.4-2-3.4 1.8-3.1 3.7.2z" /><circle cx="12" cy="12" r="3" />
        </svg>
        {update && <span className="command-caption">Atualizar</span>}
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
          className="settings-drawer"
          modal={false}
          close={() => toggle(false)}
        >
          <div className="settings-panel">
            {[
              { title: "Interface", keys: ["density", "size"] },
              { title: "Rolagens", keys: ["dice", "motion"] },
              { title: "Áudio e avisos", keys: ["audio", "quiet"] },
            ].map(group => <section className="settings-section" key={group.title}>
              <h3>{group.title}</h3>
              {group.keys.map(k => {
                const [label, ...choices] = options[k as keyof typeof options];
                return <label className="settings-row" key={k}>
                  <span>{label}</span>
                  <Select aria-label={label} value={prefs[k] ?? 0} onChange={e => set(prev => ({ ...prev, [k]: +e.target.value }))}>
                    {choices.map((choice, i) => <option key={i} value={i}>{choice}</option>)}
                  </Select>
                </label>;
              })}
              {group.title === "Interface" && document.fullscreenEnabled && <Button variant="row" onClick={() => void (document.fullscreenElement ? document.exitFullscreen() : document.documentElement.requestFullscreen()).catch(() => {})}><UiIcon name="expand" /><span>Alternar tela cheia</span></Button>}
              {group.title === "Áudio e avisos" && <label className="settings-row settings-volume"><span>Volume</span><input aria-label="Volume" type="range" min={0} max={100} value={prefs.volume ?? 60} onChange={e => set(prev => ({ ...prev, volume: +e.target.value }))}/><output>{prefs.volume ?? 60}%</output></label>}
            </section>)}
            <section className="settings-section settings-tools" aria-label="Ferramentas">
              <Accordion icon="keyboard" label="Atalhos de teclado">
                <dl className="settings-shortcuts">{[["Configurações","Ctrl + K"],["Rolador","D"],["Histórico","H"],["Configuração anterior","R"],["Desfazer","Ctrl + Z"],["Refazer","Ctrl + Shift + Z"],["Salvar cena","Ctrl + S"],["Fechar","Esc"]].map(([label,key]) => <div key={label}><dt>{label}</dt><dd><kbd>{key}</kbd></dd></div>)}</dl>
              </Accordion>
              <Accordion icon="activity" label="Conexão e diagnóstico">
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
                  <Button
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
                  </Button>
                )}
                <div className="diagnostics">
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
                  <Button
                    type="button"
                    onClick={() => window.dispatchEvent(new Event("mn-sync"))}
                  >
                    Sincronizar novamente
                  </Button>
                </div>
                <Button
                  type="button"
                  onClick={() => {
                    toggle(false);
                    window.dispatchEvent(new Event("mn-dice"));
                  }}
                >
                  Abrir rolador de emergência
                </Button>
              </Accordion>
              <InstallApp />
              {director && <Accordion icon="backup" label="Backup e recuperação"><GameBackup blocked={blocked} store={store} /></Accordion>}
            </section>
            {onLeave && <section className="settings-account"><h3>Conta</h3><Button variant="danger" disabled={leaving} onClick={() => void onLeave()}><UiIcon name="logout" /><span>{leaving ? "Saindo…" : "Sair da mesa"}</span></Button></section>}
            <footer className="settings-footer"><span>MNEMOSYNE OS · {version}</span><span data-connected={!sync && !store.failed}>{status}</span></footer>
          </div>
        </Panel>
      )}
    </>
  );
}
