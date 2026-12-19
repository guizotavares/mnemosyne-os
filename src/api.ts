import { createClient } from "@supabase/supabase-js";

declare global {
  interface Window {
    MNEMOSYNE_CONFIG?: { url: string; publishableKey: string };
    mnemosyneInvite?: string;
  }
}
const config = window.MNEMOSYNE_CONFIG;
let renewal: Promise<string | null> | null = null;
let lastRenewal: { rejected: string; fresh: string } | null = null;

// One recovery per client; never replay an ambiguous write or switch accounts.
async function renewRejectedToken(rejected: string): Promise<string | null> {
  if (!db) return null;
  const before = await db.auth.getSession();
  const session = before.data.session;
  if (before.error || !session) return null;
  if (session.access_token !== rejected) {
    return lastRenewal?.rejected === rejected && lastRenewal.fresh === session.access_token
      ? session.access_token : null;
  }
  if (!renewal) {
    renewal = (async () => {
      const { data, error } = await db!.auth.refreshSession();
      if (error || !data.session || data.session.user.id !== session.user.id) return null;
      lastRenewal = { rejected, fresh: data.session.access_token };
      return data.session.access_token;
    })().finally(() => { renewal = null; });
  }
  return renewal;
}

const authenticatedFetch: typeof fetch = async (input, init) => {
  const request = new Request(input, init);
  const url = new URL(request.url);
  const token = request.headers.get("Authorization");
  const rest = config && url.origin === new URL(config.url).origin &&
    url.pathname.startsWith("/rest/v1/");
  const mesa = config && url.origin === new URL(config.url).origin &&
    url.pathname === "/functions/v1/mesa";
  if ((!rest && !mesa) || !token?.startsWith("Bearer ")) return fetch(request);
  const retry = request.clone();
  const response = await fetch(request);
  if (response.status !== 401 || request.signal.aborted) return response;
  const failure = await response.clone().json().catch(() => null);
  if (rest ? !["PGRST301", "PGRST303"].includes(failure?.code)
    : !["Sessão expirada.", "Sessão inválida.", "Sessão necessária."].includes(failure?.error)) return response;
  // These PostgREST errors reject the JWT before executing the SQL operation.
  try {
    const fresh = await renewRejectedToken(token.slice(7));
    if (!fresh || request.signal.aborted) return response;
    const current = await db!.auth.getSession();
    if (current.error || current.data.session?.access_token !== fresh) return response;
    const headers = new Headers(retry.headers);
    headers.set("Authorization", "Bearer " + fresh);
    window.setTimeout(() => window.dispatchEvent(new Event("mn-sync")), 0);
    return fetch(new Request(retry, { headers }));
  } catch {
    return response;
  }
};
export const db =
  config?.url && config.publishableKey
    ? createClient(config.url, config.publishableKey, {
        auth: { detectSessionInUrl: false },
        global: { fetch: authenticatedFetch },
      })
    : null;
// The SDK owns session storage and automatic refresh; wake-up waits for it.
export async function resumeAuthentication(): Promise<boolean> {
  if (!db) return false;
  try {
    const { data, error } = await db.auth.getSession();
    return !error && !!data.session;
  } catch {
    return false;
  }
}
export const invite = window.mnemosyneInvite;
delete window.mnemosyneInvite;
export interface Character {
  id: string;
  name: string;
  version: number;
}
export interface Access {
  role: "director" | "player";
  character_id: string | null;
}

export async function command(
  action: string,
  argument: { character: string } | { token: string },
) {
  const { data, error } = await db!.functions.invoke("mesa", {
    body: { action, ...argument },
  });
  if (error) {
    const reason = await error.context?.json?.().catch(() => null);
    throw new Error(
      reason?.error ||
        "Não foi possível falar com a mesa. Verifique a conexão.",
    );
  }
  return data;
}
export async function identify(): Promise<Access | null> {
  const { data, error } = await db!.rpc("my_access");
  if (error) throw new Error("Não foi possível consultar seu vínculo.");
  return data;
}
