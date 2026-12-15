import { createClient } from "@supabase/supabase-js";

declare global {
  interface Window {
    MNEMOSYNE_CONFIG?: { url: string; publishableKey: string };
    mnemosyneInvite?: string;
  }
}
const config = window.MNEMOSYNE_CONFIG;
export const db =
  config?.url && config.publishableKey
    ? createClient(config.url, config.publishableKey, {
        auth: { detectSessionInUrl: false },
      })
    : null;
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
