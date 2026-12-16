import { useRef, useState } from "react";
import { db } from "./api";

export function LinkEmail() {
  const [note, set] = useState(""), [busy, lock] = useState(false);
  return (
    <details className="account">
      <summary>Vincular e-mail para voltar em outro aparelho</summary>
      <form
        onSubmit={async (e) => {
          e.preventDefault();
          if (busy) return;
          lock(true);
          const email = String(new FormData(e.currentTarget).get("email"))
            .trim();
          try {
            const { error } = await db!.auth.updateUser({ email }, {
              emailRedirectTo: location.origin + "/",
            });
            set(
              error
                ? "Não foi possível vincular. Se já tem conta, peça ao Diretor um novo convite."
                : "Confirme o e-mail recebido. Depois, use Esqueci minha senha para definir sua senha de acesso.",
            );
          } finally {
            lock(false);
          }
        }}
      >
        <label>
          E-mail de recuperação<input
            name="email"
            required
            type="email"
            autoComplete="email"
          />
        </label>
        <button type="submit" disabled={busy}>Vincular e-mail</button>
        <p role="status">{note}</p>
      </form>
    </details>
  );
}

export function Restore({ open }: { open: (id: string) => Promise<void> }) {
  const [busy, lock] = useState(false), [issue, set] = useState("");
  const chooser = useRef<HTMLInputElement>(null);
  async function restore(file: File) {
    if (busy) return;
    lock(true);
    set("");
    try {
      if (file.size > 5000000) throw Error();
      const body = await file.text(), data = JSON.parse(body);
      if (
        data.format !== "mnemosyne-ficha-v1" || typeof data.name !== "string" ||
        !data.fields
      ) throw Error();
      const hash = await crypto.subtle.digest(
        "SHA-256",
        new TextEncoder().encode(body),
      );
      const key = "mn.restore." + Array.from(new Uint8Array(hash)).join(".");
      const req = localStorage.getItem(key) || crypto.randomUUID();
      if (
        !confirm(
          "Restaurar " + data.name +
            " como uma ficha independente, sem vínculo de jogador?",
        )
      ) return;
      localStorage.setItem(key, req);
      const result = await db!.rpc("restore_sheet", {
        p_request: req,
        p_backup: data,
      }).abortSignal(AbortSignal.timeout(20000));
      if (result.error || !result.data) {
        set(
          result.error?.code === "22023"
            ? "Confira os campos do arquivo. A cópia foi cancelada."
            : "Sem confirmação. Selecione o mesmo arquivo para tentar novamente.",
        );
        return;
      }
      localStorage.removeItem(key);
      await open(result.data);
    } catch {
      set(
        "Não foi possível ler a ficha. Confira o JSON e o armazenamento do navegador.",
      );
    } finally {
      lock(false);
    }
  }
  return (
    <div>
      <input
        hidden
        type="file"
        ref={chooser}
        accept=".json,application/json"
        onChange={(e) => {
          const f = e.target.files?.[0];
          e.target.value = "";
          if (f) void restore(f);
        }}
      />
      <button
        type="button"
        disabled={busy}
        onClick={() => chooser.current?.click()}
      >
        {busy ? "Restaurando…" : "Restaurar ficha"}
      </button>
      {issue && <p role="alert">{issue}</p>}
    </div>
  );
}
