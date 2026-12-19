import { useEffect, useState } from "react";
import type { Card, Store, Value } from "./useSheets";
import { download } from "./local";
import { conditions } from "./Resources";
import { tabId } from "./local";
const fields: Record<string, string> = {
  breath: "Fôlego perdido",
  adrenaline: "Adrenalina",
  ego: "EGO",
  instability: "Instabilidade",
  hero: "Protagonismo",
  evolution: "Evoluções",
  cash: "Eurodólares",
  reserve: "Reserva",
  loaded: "Carregado",
  quantity: "Quantidade",
  name: "Nome",
  effect: "Descrição",
  mods: "Modificações",
  annotations: "Anotações",
  portrait: "Retrato",
  item: "Item",
  advantage: "Vantagem",
  implant: "Implante",
  weapon: "Arma",
  shield: "Blindagem",
  armor: "Proteção",
  loss: "Perda",
  stored: "Guardado",
  ...Object.fromEntries(conditions.map(([id, n]) => [id, n])),
};
export const readable = (k: string) =>
  k.startsWith("order") ? "Ordem dos registros" : fields[k] ??
    k.split(":")[0].replace(/[A-Z]/g, (m) => " " + m.toLowerCase());
export const showValue = (v: Value | undefined) =>
  v == null
    ? "Sem registro"
    : typeof v === "boolean"
    ? v ? "Sim" : "Não"
    : typeof v === "object"
    ? String(v.name || "Registro")
    : String(v).startsWith("data:image/")
    ? "Imagem"
    : String(v) || "Vazio";
function diff(a: Value | undefined, b: Value | undefined) {
  if (!a || typeof a !== "object") return showValue(a);
  const other = b && typeof b === "object" ? b : {} as Card;
  return [...new Set([...Object.keys(a), ...Object.keys(other)])].filter((k) =>
    a[k] !== other[k]
  ).map((k) => readable(k) + " · " + showValue(a[k])).join(" / ") ||
    showValue(a);
}
export function SaveState(
  { store, people }: { store: Store; people: { id: string; name: string }[] },
) {
  const [connected, setConnected] = useState(() => navigator.onLine);
  useEffect(() => {
    const change = () => setConnected(navigator.onLine);
    window.addEventListener("online", change);
    window.addEventListener("offline", change);
    return () => {
      window.removeEventListener("online", change);
      window.removeEventListener("offline", change);
    };
  }, []);
  const errors = [...store.edits].filter(([, d]) => d.error);
  const choices = errors.filter(([k, d]) =>
    d.error === "Conflito" || d.error === "Várias edições" ||
    d.error === "Outra aba" || !!store.alternatives.get(k)?.length);
  const pending = errors.filter(([k]) => !choices.some(([id]) => id === k));
  const current = choices[0];
  return (
    <div className="mn-sync">
      <style>{`
        .mn-sync { position: fixed; bottom: max(16px, env(safe-area-inset-bottom)); left: 16px; z-index: 45; width: min(390px, calc(100vw - 32px)); display: grid; gap: 8px; pointer-events: none; }
        .mn-sync > :not(style) { pointer-events: auto; }
        .mn-sync-card, .mn-sync-note { background: var(--ui-surface-raised,#201c2a); color: var(--ui-text,#eee9f6); border: 1px solid var(--ui-border,#51435f); border-radius: 9px; padding: 14px; box-shadow: 0 8px 24px #0004; min-width: 0; }
        .mn-sync-card { display: grid; gap: 10px; max-height: 65dvh; overflow: auto; }
        .mn-sync-head { display: flex; align-items: center; gap: 10px; }
        .mn-sync-head svg { flex: none; color: var(--ui-warning); }
        .mn-sync-head strong { font-size: 16px; display: block; }
        .mn-sync small, .mn-sync p { color: var(--ui-text-muted,#bfb7cc); font-size: 12px; margin: 0; line-height: 1.45; overflow-wrap: anywhere; }
        .mn-sync-options { display: grid; grid-template-columns: repeat(2,minmax(0,1fr)); gap: 8px; }
        .mn-sync .mn-sync-choice { display: flex; flex-direction: column; align-items: center; justify-content: center; gap: 8px; padding: 12px 8px; min-width: 0; min-height: 88px; border: 1px solid var(--ui-border,#51435f); border-radius: 7px; background: var(--ui-surface-input); color: inherit; white-space: normal; overflow-wrap: anywhere; text-align: center; }
        .mn-sync .mn-sync-choice.local { background: var(--ui-selected-bg); border-color: var(--ui-accent); }
        .mn-sync-choice b { font-size: 21px; line-height: 1.2; max-width: 100%; overflow-wrap: anywhere; }
        .mn-sync-choice span { font-size: 12px; }
        .mn-sync button:focus-visible { outline: 2px solid var(--ui-focus); outline-offset: 2px; }
        .mn-sync-note { padding: 9px 12px; font-size: 12px; display: flex; flex-wrap: wrap; align-items: center; gap: 8px; }
        .mn-sync-note button { min-height: 36px; }
        @media(max-width: 600px) { .mn-sync { left: 8px; width: calc(100vw - 16px); bottom: max(8px,env(safe-area-inset-bottom)); } .mn-sync-card { max-height: 60dvh; } .mn-sync-note button { min-height: 44px; } }
      `}</style>
      {store.cacheFailed && <div className="mn-sync-note" role="alert">Armazenamento indisponível. Mantenha a página aberta até salvar.</div>}
      {[...store.corrupt].map(([k,v]) => (
        <div className="mn-sync-note" key={k} role="alert">
          Edição local ilegível
          <button type="button" onClick={() => download("pendencia.txt",v)}>Recuperar arquivo</button>
          <button type="button" onClick={() => confirm("Descartar este registro ilegível?") && store.discardBad(k)}>Descartar</button>
        </div>
      ))}
      {!connected ? <div className="mn-sync-note" role="status">Sem internet · {store.cacheFailed ? "Mantenha a página aberta." : "Alterações pendentes serão reenviadas ao reconectar."}</div> :
        store.failed ? <div className="mn-sync-note" role="status">Não foi possível sincronizar as fichas. <button type="button" onClick={store.refresh}>Tentar novamente</button></div> : null}
      {pending.map(([k,d]) => (
        <div className="mn-sync-note" key={k} role="status">
          <span>{readable(d.row.field.split(":")[0])} · {d.error === "Pendente" ? "Aguardando sincronização" : d.error === "Valor inválido" ? "Valor não aceito" : "Alteração ainda não sincronizada"}</span>
          {connected && <button type="button" disabled={d.running} onClick={() => store.decide(k,true)}>Tentar novamente</button>}
          <button type="button" disabled={d.running} onClick={() => { if(confirm("Descartar sua alteração local?")) store.decide(k,false); }}>Descartar edição</button>
        </div>
      ))}
      {current && (() => {
        const [k,d] = current;
        const remote = store.saved.get(k)?.value;
        const list = [d,...store.alternatives.get(k) ?? []];
        const multiple = list.length > 1 || d.error === "Várias edições";
        return (
          <section className="mn-sync-card" aria-label="Resolver alterações" key={k}>
            <div className="mn-sync-head">
              <svg width="25" height="25" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" aria-hidden="true"><path d="M20 7v5h-5M4 17v-5h5M5 9a8 8 0 0 1 13-4l2 2M4 17l2 2a8 8 0 0 0 13-4"/></svg>
              <div><strong>Qual valor deseja manter?</strong><small>{people.find(p => p.id === d.row.character_id)?.name ?? "Ficha"} · {readable(d.row.field.split(":")[0])}</small></div>
            </div>
            <p>{multiple ? "Existem várias edições deste registro. Escolha qual deve permanecer." : "Este registro tem duas versões diferentes. Escolha qual deve permanecer."}</p>
            <div className="mn-sync-options">
              {list.map(({row},i) => (
                <button className="mn-sync-choice local" type="button" key={i} disabled={d.running || !connected} onClick={() => multiple ? store.resolve(k,i) : store.decide(k,true)}>
                  <small>{!row.tab ? "Edição recuperada" : row.tab === tabId ? "Sua alteração" : "Outra aba"}</small>
                  <b>{diff(row.value,remote)}</b><span>Manter este valor</span>
                </button>
              ))}
              <button className="mn-sync-choice" type="button" disabled={d.running} onClick={() => multiple ? store.resolve(k,-1) : store.decide(k,false)}>
                <small>Valor da mesa</small><b>{diff(remote,d.row.value)}</b><span>Usar valor da mesa</span>
              </button>
            </div>
            <small>Apenas este registro será atualizado.{choices.length > 1 ? " · "+choices.length+" escolhas pendentes" : ""}</small>
          </section>
        );
      })()}
    </div>
  );
}
