import { useEffect, useState, type FormEvent } from "react";
import { createClient, isAuthRetryableFetchError } from "@supabase/supabase-js";

const fragment = new URLSearchParams(location.hash.slice(1));
export const recovering = fragment.get("type") === "recovery" || fragment.has("error_code");
if (recovering) history.replaceState(null, "", location.pathname);

export function Recovery({ initialEmail = "" }: { initialEmail?: string }) {
  const config = window.MNEMOSYNE_CONFIG!;
  const [client] = useState(() => createClient(config.url, config.publishableKey, {
    auth: {
      storageKey: "mnemosyne-recovery",
      persistSession: false,
      autoRefreshToken: false,
      detectSessionInUrl: false,
    },
  }));
  const [step, setStep] = useState<"email" | "link" | "password" | "done">("email");
  const [email, setEmail] = useState(initialEmail);
  const [busy, setBusy] = useState(recovering);
  const [error, setError] = useState("");
  const disconnected = "Confira a conexão e tente novamente.";
  const invalid = "Link inválido ou expirado. Solicite um novo e-mail e use o link mais recente.";

  useEffect(() => {
    if (!recovering) return;
    const access_token = fragment.get("access_token");
    const refresh_token = fragment.get("refresh_token");
    fragment.delete("access_token");
    fragment.delete("refresh_token");
    async function resume() {
      try {
        if (!access_token || !refresh_token) throw new Error();
        const result = await client.auth.setSession({ access_token, refresh_token });
        if (result.error) throw result.error;
        if (!result.data.user) throw new Error();
        setEmail(result.data.user.email || "");
        setStep("password");
      } catch (e) {
        setError(isAuthRetryableFetchError(e) ? "Não foi possível verificar o link. Confira a conexão e abra o e-mail de novo." : invalid);
      } finally {
        setBusy(false);
      }
    }
    void resume();
  }, [client]);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy) return;
    const form = event.currentTarget;
    const fields = new FormData(form);
    setError("");
    setBusy(true);
    try {
      if (step === "email") {
        const result = await client.auth.resetPasswordForEmail(email.trim(), {
          redirectTo: location.origin + "/",
        });
        if (result.error) {
          setError(result.error.status === 429
            ? "Limite de envios atingido. Aguarde antes de tentar novamente."
            : "Falha ao solicitar o e-mail. Confira a conexão e tente de novo.");
          return;
        }
        setStep("link");
      } else if (step === "link") {
        const link = new URL(String(fields.get("link")).trim());
        const token = link.searchParams.get("token");
        if (link.origin !== new URL(config.url).origin || link.pathname !== "/auth/v1/verify"
          || link.searchParams.get("type") !== "recovery" || !token) throw new Error();
        const result = await client.auth.verifyOtp({ type: "recovery", token_hash: token });
        if (result.error) throw result.error;
        if (!result.data.session) throw new Error();
        setEmail(result.data.user?.email || "");
        setStep("password");
      } else if (step === "password") {
        const password = String(fields.get("password"));
        if (password !== fields.get("repeat")) {
          setError("As senhas precisam ser iguais.");
          return;
        }
        const result = await client.auth.updateUser({ password });
        if (result.error) {
          if (isAuthRetryableFetchError(result.error)) setError(disconnected);
          else if (result.error.status === 401 || result.error.status === 403 || result.error.name === "AuthSessionMissingError") {
            setStep("email");
            setError(invalid);
          } else setError("Não foi possível salvar. Tente uma senha diferente e mais forte.");
          return;
        }
        setStep("done");
        await client.auth.signOut({ scope: "local" });
      }
    } catch (e) {
      setError(step === "link" && !isAuthRetryableFetchError(e) ? invalid : disconnected);
    } finally {
      setBusy(false);
    }
  }
  return <section className="gate">
    <span className="rule" />
    <h1>{step === "done" ? "Senha alterada" : step === "password" ? "Nova senha" : "Recuperar senha"}</h1>
    {step === "done" ? <p>Entre com sua nova senha para acessar a mesa.</p> :
      <form key={step} onSubmit={submit}>
        {step === "email" && <label>E-mail
          <input readOnly={busy} type="email" required autoComplete="username" value={email} onChange={e => setEmail(e.target.value)} />
        </label>}
        {step === "link" && <>
          <p>Se o e-mail estiver cadastrado, você receberá uma mensagem do Supabase. Copie o endereço do link de recuperação sem abri-lo e cole aqui.</p>
          <label>Link de recuperação<input readOnly={busy} name="link" type="password" autoComplete="off" required /></label>
        </>}
        {step === "password" && <>
          <p>{email}</p>
          <label>Nova senha<input readOnly={busy} name="password" type="password" autoComplete="new-password" minLength={8} required /></label>
          <label>Confirme a nova senha<input readOnly={busy} name="repeat" type="password" autoComplete="new-password" minLength={8} required /></label>
        </>}
        {error && <p role="alert">{error}</p>}
        <button type="submit" className="accent" disabled={busy}>{busy ? "Aguarde…" :
          step === "email" ? "Enviar link" : step === "link" ? "Verificar link" : "Salvar nova senha"}</button>
        {step === "email" && <button type="button" disabled={busy} onClick={() => {setError("");setStep("link");}}>Já tenho o link</button>}
        {step === "link" && <button type="button" disabled={busy} onClick={() => {setError("");setStep("email");}}>Solicitar outro link</button>}
      </form>}
    <a className="back" href="/">Voltar ao login</a>
  </section>;
}
