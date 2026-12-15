// supabase/functions/mesa/random.ts
var secureByte = () => {
  const b = new Uint8Array(1);
  globalThis.crypto.getRandomValues(b);
  return b[0];
};
function uniformIndex(size, source = secureByte) {
  if (!Number.isInteger(size) || size < 1 || size > 256) throw new RangeError("Intervalo inv\xE1lido");
  const limit = 256 - 256 % size;
  for (; ; ) {
    const b = source();
    if (!Number.isInteger(b) || b < 0 || b > 255) throw new Error("Fonte aleat\xF3ria inv\xE1lida");
    if (b < limit) return b % size;
  }
}
function flipCoin() {
  return uniformIndex(2) === 0 ? "cara" : "coroa";
}

// supabase/functions/mesa/engine.ts
var MIN_DICE = 2;
var MAX_DICE = 9;
function uniformD6() {
  return uniformIndex(6) + 1;
}
function groups(dice, lost = false) {
  const counts = /* @__PURE__ */ new Map();
  for (const d of dice) if (d.lost === lost) {
    const list = counts.get(d.face) ?? [];
    list.push(d);
    counts.set(d.face, list);
  }
  return [...counts.entries()].map(([face, dice2]) => ({ face, dice: dice2, level: Math.min(dice2.length, 6) })).sort((a, b) => b.dice.length - a.dice.length || a.face - b.face);
}
var successes = (dice) => groups(dice).filter((g) => g.level >= 2);
var available = (dice) => groups(dice).filter((g) => g.level === 1).flatMap((g) => g.dice);
function strength(dice) {
  let jackpots = 0, conventional = 0;
  for (const g of successes(dice)) if (g.level === 6) jackpots++;
  else conventional += 3 ** (g.level - 2);
  return [jackpots, conventional];
}
function better(next, previous) {
  const [j, s] = strength(next), [p, q] = strength(previous);
  return j > p || j === p && s > q;
}
function start(count, bet, random = uniformD6, id = String(Date.now())) {
  if (!Number.isInteger(count) || count < MIN_DICE || count > MAX_DICE) throw new Error("Reserva inv\xE1lida");
  return { id, bet, dice: Array.from({ length: count }, (_, id2) => ({ id: id2, face: random(), lost: false })), phase: "initial", last: "initial", message: "" };
}
function can(roll, action) {
  if (!roll || available(roll.dice).length === 0) return false;
  if (action === "allin") return roll.phase === "improved";
  return roll.phase === "initial" && (action === "free" || successes(roll.dice).length > 0);
}
function reroll(roll, action, random = uniformD6) {
  if (!can(roll, action)) throw new Error("Etapa indispon\xEDvel");
  const ids = new Set(available(roll.dice).map((d) => d.id));
  let dice = roll.dice.map((d) => ids.has(d.id) ? { ...d, face: random() } : d);
  const improved = better(dice, roll.dice);
  let phase = improved && action !== "allin" && available(dice).length > 0 ? "improved" : "finished";
  let message = improved ? "Resultado melhorado." : "Nenhuma melhora.";
  if (!improved && action === "reroll") {
    phase = "choose-loss";
    message = "Escolha um Sucesso para perder.";
  }
  if (!improved && action === "free") message = "Nenhuma melhora. Seus Sucessos foram preservados.";
  if (!improved && action === "allin") {
    const lostIds = new Set(successes(dice).flatMap((g) => g.dice.map((d) => d.id)));
    dice = dice.map((d) => lostIds.has(d.id) ? { ...d, lost: true } : d);
    message = "Tudo ou Nada: todos os Sucessos perdidos.";
  }
  return { ...roll, dice, phase, last: action, message };
}
function lose(roll, face) {
  if (roll.phase !== "choose-loss" || !successes(roll.dice).some((g) => g.face === face)) throw new Error("Escolha inv\xE1lida");
  return { ...roll, dice: roll.dice.map((d) => d.face === face ? { ...d, lost: true } : d), phase: "finished", message: "Sucesso perdido." };
}

// supabase/functions/mesa/dice.ts
function uuid(s) {
  return typeof s === "string" && /^[a-f0-9]{8}(-[a-f0-9]{4}){3}-[a-f0-9]{12}$/.test(s);
}
function valid(p) {
  if (!p || typeof p.step !== "string" || !Number.isSafeInteger(p.expected) || p.expected < 0) return false;
  const keys = (...more) => Object.keys(p).every((k) => ["step", "expected", ...more].includes(k));
  const range = (n, min, max) => typeof n === "number" && Number.isInteger(n) && n >= min && n <= max;
  switch (p.step) {
    case "coin":
      return keys();
    case "mnemosyne":
      return keys("count", "bet") && typeof p.bet === "boolean" && range(p.count, 2, 9);
    case "d6":
      return keys("count") && range(p.count, 1, 9);
    case "roulette":
      return keys("count") && range(p.count, 0, 6);
    case "lose":
      return keys("roll", "face") && uuid(p.roll) && range(p.face, 1, 6);
    default:
      return ["reroll", "free", "allin"].includes(p.step) && keys("roll") && uuid(p.roll);
  }
}
function resolve(p, head, random = uniformD6) {
  if (!valid(p)) throw Error("Comando inv\xE1lido");
  const count = p.count;
  switch (p.step) {
    case "mnemosyne":
      return { kind: "mnemosyne", roll: start(count, p.bet, random) };
    case "d6": {
      const dice = Array.from({ length: count }, () => random());
      return { kind: "d6", dice, sum: dice.reduce((s, f) => s + f, 0) };
    }
    case "coin":
      return { kind: "coin", side: flipCoin() };
    case "roulette": {
      const face = count === 6 ? null : random();
      return {
        kind: "roulette",
        count,
        face,
        failed: face === null || face <= count
      };
    }
    case "lose":
    case "reroll":
    case "free":
    case "allin":
      if (head?.kind === "mnemosyne") {
        return {
          kind: "mnemosyne",
          roll: p.step === "lose" ? lose(head.roll, p.face) : reroll(head.roll, p.step, random)
        };
      }
  }
  throw Error("Etapa inv\xE1lida");
}

// supabase/functions/mesa/index.ts
var base = Deno.env.get("SUPABASE_URL");
var publicKey = Deno.env.get("SUPABASE_ANON_KEY");
var serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
var cors = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, apikey, content-type, x-client-info",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
  "Cache-Control": "no-store"
};
function reply(value, status = 200) {
  return Response.json(value, { status, headers: cors });
}
function hex(bytes) {
  return Array.from(
    new Uint8Array(bytes),
    (byte) => byte.toString(16).padStart(2, "0")
  ).join("");
}
Deno.serve(async (request) => {
  if (request.method === "OPTIONS") {
    return new Response(null, { headers: cors });
  }
  if (request.method !== "POST") return reply({ error: "Use POST." }, 405);
  const bearer = request.headers.get("Authorization") || "";
  if (!bearer.startsWith("Bearer ")) {
    return reply({ error: "Sess\xE3o necess\xE1ria." }, 401);
  }
  try {
    const auth = await fetch(base + "/auth/v1/user", {
      headers: { apikey: publicKey, Authorization: bearer }
    });
    if (!auth.ok) return reply({ error: "Sess\xE3o expirada." }, 401);
    const { id } = await auth.json();
    if (!id) return reply({ error: "Sess\xE3o inv\xE1lida." }, 401);
    const body = await request.json().catch(() => null);
    if (!body || typeof body !== "object") {
      return reply({ error: "Comando inv\xE1lido." }, 400);
    }
    const action = body.action;
    if (action === "roll") {
      if (!uuid(body.request) || !valid(body.params) || Object.keys(body).length !== 3) {
        return reply({ error: "Par\xE2metros inv\xE1lidos." }, 400);
      }
      async function gate(p_result) {
        const res = await fetch(base + "/rest/v1/rpc/roll_command", {
          method: "POST",
          headers: {
            apikey: serviceKey,
            Authorization: "Bearer " + serviceKey,
            "Content-Type": "application/json"
          },
          body: JSON.stringify({
            p_actor: id,
            p_request: body.request,
            p_params: body.params,
            p_result
          })
        });
        if (!res.ok) throw Error("RPC");
        return res.json();
      }
      let receipt = await gate(null);
      if (!receipt.error && !receipt.event) {
        let result2;
        try {
          result2 = resolve(body.params, receipt.head);
        } catch {
          return reply({ error: "Etapa indispon\xEDvel." }, 409);
        }
        receipt = await gate(result2);
      }
      return reply(receipt, receipt.error ? 409 : 200);
    }
    const playerAction = action === "peek" || action === "redeem";
    if (!playerAction && !["issue", "replace", "cancel", "disconnect"].includes(action)) {
      return reply({ error: "Comando inv\xE1lido." }, 400);
    }
    const argument = playerAction ? "token" : "character";
    if (Object.keys(body).some((key) => key !== "action" && key !== argument) || typeof body[argument] !== "string" || !(playerAction ? /^[0-9a-f]{64}$/ : /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i).test(body[argument])) {
      return reply({ error: "Par\xE2metros inv\xE1lidos." }, 400);
    }
    const issue = action === "issue" || action === "replace";
    const token = issue ? hex(crypto.getRandomValues(new Uint8Array(32)).buffer) : body.token;
    const digest = token ? hex(
      await crypto.subtle.digest(
        "SHA-256",
        new TextEncoder().encode(token)
      )
    ) : null;
    const result = await fetch(base + "/rest/v1/rpc/invite_command", {
      method: "POST",
      headers: {
        apikey: serviceKey,
        Authorization: "Bearer " + serviceKey,
        "Content-Type": "application/json"
      },
      body: JSON.stringify({
        p_actor: id,
        p_action: action,
        p_character: body.character || null,
        p_digest: digest
      })
    });
    if (!result.ok) {
      const reason = await result.json().catch(() => ({}));
      if (reason.code === "42501") {
        return reply({ error: "Acesso restrito ao Diretor." }, 403);
      }
      return reply({ error: "N\xE3o foi poss\xEDvel concluir o comando." }, 503);
    }
    const data = await result.json();
    if (data.error) return reply(data, 409);
    return reply(issue ? { token } : data);
  } catch {
    return reply({ error: "Servi\xE7o indispon\xEDvel. Tente novamente." }, 503);
  }
});
