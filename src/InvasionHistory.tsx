import { useEffect, useState } from "react";
import { db } from "./api";

type Item = { id: string; name?: string; at: string; change: string };

export function InvasionHistory(
  { moduleId, seq }: { moduleId: string; seq: number },
) {
  const [pages, setPages] = useState<(Item | null)[]>([null]);
  const [rows, setRows] = useState<Item[]>([]);
  const [retry, repeat] = useState(0);
  const [state, status] = useState<"loading" | "error" | "ready">("loading");
  const cursor = pages.at(-1);
  // Keep a stable cursor while reading older pages. A new scene revision
  // remounts the projection, including when visibility or membership changes.
  const refresh = cursor ? 0 : seq;
  useEffect(() => {
    let cancelled = false;
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 12000);
    status("loading");
    void db!.rpc("invasion_page", {
      p_module: moduleId,
      p_before: cursor?.at ?? null,
      p_id: cursor?.id ?? null,
    }).abortSignal(controller.signal).then(({ data, error }) => {
      clearTimeout(timeout);
      if (cancelled) return;
      if (error || !Array.isArray(data)) {
        setRows([]);
        status("error");
        return;
      }
      setRows(data);
      status("ready");
    });
    return () => {
      cancelled = true;
      controller.abort();
      clearTimeout(timeout);
    };
  }, [moduleId, cursor, refresh, retry]);

  return (
    <div
      className="invasion"
      aria-label="Histórico da invasão"
      role="region"
      aria-busy={state === "loading"}
    >
      {state === "error"
        ? (
          <button type="button" onClick={() => repeat((n) => n + 1)}>
            Tentar carregar novamente
          </button>
        )
        : rows.length
        ? rows.slice(0, 60).map((e) => (
          <div key={e.id}>
            <time dateTime={e.at}>
              {new Date(e.at).toLocaleString("pt-BR")}
            </time>{" "}
            {e.name && <>{e.name} ·</>}
            {e.change}
          </div>
        ))
        : state === "loading"
        ? "Carregando…"
        : "Sem alterações registradas."}
      {pages.length > 1 && (
        <button
          type="button"
          onClick={() => {
            setRows([]);
            setPages([null]);
          }}
        >
          Mais recentes
        </button>
      )}
      {pages.length > 2 && (
        <button
          type="button"
          onClick={() => {
            setRows([]);
            setPages((prev) => prev.slice(0, -1));
          }}
        >
          Voltar uma página
        </button>
      )}
      {rows.length > 60 && (
        <button
          type="button"
          disabled={state === "loading"}
          onClick={() => {
            setPages((prev) => [...prev, rows[59]]);
            setRows([]);
          }}
        >
          Mais antigas
        </button>
      )}
    </div>
  );
}
