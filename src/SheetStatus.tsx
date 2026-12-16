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
  return (
    <div className="sheetstate" role="status">
      {store.cacheFailed && (
        <p role="alert">
          Armazenamento indisponível ou cheio. Mantenha esta página aberta até a
          confirmação.
        </p>
      )}
      {[...store.corrupt].map(([k, v]) => (
        <div key={k}>
          Edição local ilegível{" "}
          <button type="button" onClick={() => download("pendencia.txt", v)}>
            Recuperar arquivo
          </button>
          <button
            type="button"
            onClick={() =>
              confirm("Descartar este registro ilegível?") &&
              store.discardBad(k)}
          >
            Descartar
          </button>
        </div>
      ))}
      {store.failed
        ? (
          <button type="button" onClick={store.refresh}>
            Falha ao sincronizar fichas · Tentar de novo
          </button>
        )
        : !store.online
        ? "Abrindo fichas…"
        : store.edits.size && ![...store.edits.values()].some((d) => d.error)
        ? "Salvando…"
        : ""}
      {[...store.edits].map(([k, d]) => {
        if (!d.error) return null;
        const remote = store.saved.get(k)?.value;
        const list = [d, ...store.alternatives.get(k) ?? []],
          multiple = list.length > 1 || d.error === "Várias edições";
        return (
          <div key={k} role="alert">
            <b>
              {people.find((p) => p.id === d.row.character_id)?.name ?? "Ficha"}
              {" "}
              · {readable(d.row.field.split(":")[0])}
            </b>
            <p>
              {d.error === "Pendente"
                ? "Pendente · reenvio ao reconectar"
                : d.error}
            </p>
            {list.map(({ row }, i) => (
              <div key={i}>
                <p>
                  {!row.tab
                    ? "Edição recuperada"
                    : row.tab === tabId
                    ? "Sua edição"
                    : "Outra aba " + row.tab.slice(0, 4)} ·{" "}
                  {diff(row.value, remote)}
                </p>
                <button
                  type="button"
                  disabled={d.running}
                  onClick={() =>
                    multiple ? store.resolve(k, i) : store.decide(k, true)}
                >
                  {multiple
                    ? "Escolher esta e descartar as demais"
                    : d.error === "Conflito"
                    ? "Usar minha edição"
                    : "Tentar de novo"}
                </button>
              </div>
            ))}
            <p>Valor da mesa · {diff(remote, d.row.value)}</p>
            <button
              type="button"
              disabled={d.running}
              onClick={() =>
                multiple ? store.resolve(k, -1) : store.decide(k, false)}
            >
              Usar valor da mesa
            </button>
          </div>
        );
      })}
    </div>
  );
}
