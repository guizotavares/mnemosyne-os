import { usePending } from "./useAppLifecycle";
import type { Store } from "./useSheets";
import { useState } from "react";
import { db } from "./api";
import { download } from "./local";
import { Button } from "./ui/Button";
type Copy = {
  id: string;
  format: string;
  version: number;
  date: string;
  data: string;
};
export async function exportGame() {
  const { data, error } = await db!.rpc("export_game");
  if (error || !data) throw Error("Não foi possível exportar a campanha.");
  download(
    "campanha-" + new Date().toISOString().replaceAll(":", "-") + ".json",
    data,
  );
  return data as Copy;
}
export function GameBackup(
  { blocked, store }: { blocked: () => boolean; store: Store },
) {
  const [busy, lock] = useState(false),
    [issue, set] = useState(""),
    [preview, show] = useState<{ copy: Copy; stats: Record<string, number> }>();
  usePending(store, "Cópia de campanha em andamento", busy);
  async function act(mode: "download" | "check" | "restore", file?: File) {
    if (busy) return;
    set("");
    lock(true);
    try {
      if (mode === "download") {
        await exportGame();
        return;
      }
      if (mode === "check") show(undefined);
      const copy = mode === "check" && file
        ? JSON.parse(await file.text())
        : preview?.copy;
      if (copy?.format !== "mnemosyne-game" || copy.version !== 2) {
        throw Error("Formato incompatível.");
      }
      if (mode === "restore" && blocked()) {
        throw Error("Resolva as edições pendentes antes de restaurar.");
      }
      const backup = mode === "restore" ? await exportGame() : null;
      if (
        backup &&
        !confirm(
          "Confira o download da cópia preventiva. Substituir os registros correspondentes e a cena ativa?",
        )
      ) return;
      const { data, error } = await db!.rpc("restore_game", {
        p_copy: copy,
        p_before: backup?.id ?? null,
      });
      if (error) {
        throw Error(
          ["22023", "40001"].includes(error.code)
            ? error.message
            : "Sem confirmação. Verifique o estado da campanha antes de tentar novamente.",
        );
      }
      if (backup) {
        show(undefined);
        set("Campanha restaurada.");
        window.dispatchEvent(new Event("mn-sync"));
      } else show({ copy, stats: data });
    } catch (e) {
      set(
        e instanceof SyntaxError
          ? "Arquivo ilegível."
          : e instanceof Error
          ? e.message
          : "Falha na operação.",
      );
    } finally {
      lock(false);
    }
  }
  return (
    <section>
      <h3>Dados da campanha</h3>
      <p>
        Cópia privada do jogo. Não inclui contas, convites nem infraestrutura.
        Restauração na mesa de origem.
      </p>
      <Button disabled={busy} onClick={() => act("download")}>
        Exportar campanha
      </Button>
      <label>
        Conferir cópia<input
          disabled={busy}
          type="file"
          accept=".json"
          onChange={(e) => {
            const f = e.target.files?.[0];
            e.target.value = "";
            if (f) void act("check", f);
          }}
        />
      </label>
      {preview && (
        <div>
          <p>
            {preview.stats.characters} personagens · {preview.stats.drafts}{" "}
            cenas · {preview.stats.rolls} eventos ·{" "}
            {preview.stats.episodes ?? 0} episódios ·{" "}
            {preview.stats.templates ?? 0} modelos
          </p>
          <p>
            Atualiza registros por ID e recupera a cena ativa. Preserva
            vínculos, históricos e registros adicionais.
          </p>
          <Button disabled={busy} onClick={() => act("restore")}>
            Baixar cópia preventiva e restaurar
          </Button>
        </div>
      )}
      <span role="status">{issue}</span>
    </section>
  );
}
