import type { Store } from "./useSheets";
import { usePending } from "./useAppLifecycle";
import { useEffect, useState, type ReactNode } from "react";
import { Button } from "./ui/Button";
import { Accordion } from "./ui/Accordion";
import { db } from "./api";
import { persist, read, tabId } from "./local";

type Draft = { before: string; body: string };
export function EpisodeNotes(
  { id, saved, sheets, notesId, notesOpen, actions }: {
    id: string; saved: string; sheets: Store; notesId: string; notesOpen: boolean; actions: ReactNode;
  },
) {
  const prefix = "mn.episode." + sheets.scope + "." + id + ".";
  const key = prefix + tabId;
  const [draft, edit] = useState<Draft | undefined>(() => {
    const local = read<Draft | null>(key, null);
    if (typeof local?.before === "string" && typeof local.body === "string") {
      return local;
    }
  });
  const [busy, lock] = useState(false);
  usePending(sheets, "Anotações de episódio", !!draft || busy);
  const [error, fail] = useState("");
  const [copies, list] = useState<string[]>([]);
  useEffect(() => {
    function scan() {
      try {
        list(
          Object.keys(localStorage).filter((k) =>
            k.startsWith(prefix) && k !== key
          ).sort(),
        );
      } catch {
        fail("Armazenamento indisponível. Salve antes de sair.");
      }
    }
    scan();
    window.addEventListener("storage", scan);
    return () => window.removeEventListener("storage", scan);
  }, [key, prefix]);
  function change(next?: Draft) {
    edit(next);
    fail(persist(key, next) ? "" : "Sem cópia local. Salve antes de sair.");
  }
  const conflict = !!draft && draft.before !== saved && draft.body !== saved;
  async function save(close: boolean) {
    if (
      busy || conflict ||
      (close && !confirm("Encerrar o episódio e salvar as anotações?"))
    ) return;
    lock(true);
    try {
      const { error } = await db!.rpc("episode_notes", {
        p_id: id,
        p_before: draft?.before ?? saved,
        p_notes: draft?.body ?? saved,
        p_close: close,
      });
      if (error) {
        fail(
          error.code === "40001"
            ? "O episódio mudou em outra janela. Confira a versão da mesa."
            : "Sem confirmação. Tente salvar novamente.",
        );
      } else change();
      window.dispatchEvent(new Event("mn-tests"));
    } finally {
      lock(false);
    }
  }
  return (
    <>
      <div className="hub-episode-actions">
        {actions}
        <Button variant="danger" className="hub-episode-end" disabled={busy || conflict}
          onClick={() => save(true)}>Encerrar episódio</Button>
      </div>
      {error && <small role="alert">{error}</small>}
      {draft && !notesOpen && <small role="status">{conflict ? "Conflito nas anotações. Abra Anotações para revisar." : "Anotações com edição pendente."}</small>}
      <div id={notesId} className="hub-episode-panel" hidden={!notesOpen}>
        {copies.map((k) => {
          const other = read<Draft | null>(k, null);
          return (
            <Accordion key={k} icon="backup" label="Anotações locais · outra aba">
              {typeof other?.body === "string" &&
                typeof other.before === "string" && (
                <>
                  <p>{other.body}</p>
                  <button
                    type="button"
                    disabled={busy || !!draft}
                    onClick={() => change(other)}
                  >
                    Recuperar edição
                  </button>
                </>
              )}
              <button
                type="button"
                onClick={() => {
                  if (
                    confirm("Descartar a cópia local desta aba?") &&
                    persist(k, undefined)
                  ) list((all) => all.filter((x) => x !== k));
                }}
              >
                Descartar cópia
              </button>
            </Accordion>
          );
        })}
        <label>
          Anotações privadas<textarea
            maxLength={20000}
            readOnly={busy}
            value={draft?.body ?? saved}
            onChange={(e) =>
              change({ before: draft?.before ?? saved, body: e.target.value })}
          />
        </label>
        {conflict && (
          <div>
            Na mesa · {saved || "Vazio"}
            <button
              type="button"
              onClick={() => change({ ...draft, before: saved })}
            >
              Manter minha edição
            </button>
            <button type="button" onClick={() => change()}>
              Usar versão da mesa
            </button>
          </div>
        )}
        {draft && (
          <Button variant="primary" disabled={busy || conflict} onClick={() => save(false)}>
            Salvar anotações
          </Button>
        )}
      </div>
    </>
  );
}
