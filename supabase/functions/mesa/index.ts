import { resolve, type Result, uuid, valid } from "./dice.ts";
// Supabase Edge Function · mesa. JWT validated by Auth on every command.
const base = Deno.env.get("SUPABASE_URL")!;
const publicKey = Deno.env.get("SUPABASE_ANON_KEY")!;
const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
const cors = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers":
    "authorization, apikey, content-type, x-client-info, x-region",
  "Access-Control-Max-Age": "600",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
  "Cache-Control": "no-store",
};
function reply(value: unknown, status = 200) {
  return Response.json(value, { status, headers: cors });
}
function hex(bytes: ArrayBuffer) {
  return Array.from(
    new Uint8Array(bytes),
    (byte) => byte.toString(16).padStart(2, "0"),
  ).join("");
}

Deno.serve(async (request) => {
  if (request.method === "OPTIONS") {
    return new Response(null, { headers: cors });
  }
  if (request.method !== "POST") return reply({ error: "Use POST." }, 405);
  const bearer = request.headers.get("Authorization") || "";
  if (!bearer.startsWith("Bearer ")) {
    return reply({ error: "Sessão necessária." }, 401);
  }
  try {
    const auth = await fetch(base + "/auth/v1/user", {
      headers: { apikey: publicKey, Authorization: bearer },
    });
    if (!auth.ok) return reply({ error: "Sessão expirada." }, 401);
    const { id } = await auth.json();
    if (!id) return reply({ error: "Sessão inválida." }, 401);
    const body = await request.json().catch(() => null);
    if (!body || typeof body !== "object") {
      return reply({ error: "Comando inválido." }, 400);
    }
    const action = body.action;
    if (action === "roll") {
      if (
        !uuid(body.request) || !valid(body.params) ||
        Object.keys(body).length !== 3
      ) {
        return reply({ error: "Parâmetros inválidos." }, 400);
      }
      const gate = async (p_result: Result | null) => {
        const res = await fetch(base + "/rest/v1/rpc/roll_command", {
          method: "POST",
          headers: {
            apikey: serviceKey,
            Authorization: "Bearer " + serviceKey,
            "Content-Type": "application/json",
          },
          body: JSON.stringify({
            p_actor: id,
            p_request: body.request,
            p_params: body.params,
            p_result,
          }),
        });
        if (!res.ok) throw Error("RPC");
        return res.json();
      };
      // Fresh rolls need no previous dice. The same atomic RPC still checks
      // membership, version, outstanding losses and idempotent receipts.
      const fresh = ["mnemosyne", "d6", "coin", "roulette"].includes(
        body.params.step,
      );
      let receipt = await gate(fresh ? resolve(body.params, null) : null);
      if (!receipt.error && !receipt.event) {
        let result: Result;
        try {
          result = resolve(body.params, receipt.head);
        } catch {
          return reply({ error: "Etapa indisponível." }, 409);
        }
        receipt = await gate(result);
      }
      return reply(receipt, receipt.error ? 409 : 200);
    }
    const playerAction = action === "peek" || action === "redeem";
    if (
      !playerAction &&
      !["issue", "replace", "cancel", "disconnect"].includes(action)
    ) {
      return reply({ error: "Comando inválido." }, 400);
    }
    const argument = playerAction ? "token" : "character";
    if (
      Object.keys(body).some((key) => key !== "action" && key !== argument) ||
      typeof body[argument] !== "string" ||
      !(
        playerAction
          ? /^[0-9a-f]{64}$/
          : /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i
      ).test(body[argument])
    ) {
      return reply({ error: "Parâmetros inválidos." }, 400);
    }

    const issue = action === "issue" || action === "replace";
    const token = issue
      ? hex(crypto.getRandomValues(new Uint8Array(32)).buffer)
      : body.token;
    const digest = token
      ? hex(
        await crypto.subtle.digest(
          "SHA-256",
          new TextEncoder().encode(token),
        ),
      )
      : null;
    const result = await fetch(base + "/rest/v1/rpc/invite_command", {
      method: "POST",
      headers: {
        apikey: serviceKey,
        Authorization: "Bearer " + serviceKey,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        p_actor: id,
        p_action: action,
        p_character: body.character || null,
        p_digest: digest,
      }),
    });
    if (!result.ok) {
      const reason = await result.json().catch(() => ({}));
      if (reason.code === "42501") {
        return reply({ error: "Acesso restrito ao Diretor." }, 403);
      }
      return reply({ error: "Não foi possível concluir o comando." }, 503);
    }
    const data = await result.json();
    if (data.error) return reply(data, 409);
    return reply(issue ? { token } : data);
  } catch {
    return reply({ error: "Serviço indisponível. Tente novamente." }, 503);
  }
});
