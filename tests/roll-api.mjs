// Checks the deployed API of a disposable local project with a bootstrapped Director.
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { createClient } from "@supabase/supabase-js";

const {
  MN_TEST_URL: url,
  MN_TEST_KEY: key,
  MN_TEST_EMAIL: email,
  MN_TEST_PASSWORD: password,
} = process.env;
if (
  !url ||
  !key ||
  !email ||
  !password ||
  !["localhost", "127.0.0.1"].includes(new URL(url).hostname)
) {
  throw new Error(
    "Configure os dados da mesa de teste local conforme INSTALL.md.",
  );
}
const client = () =>
  createClient(url, key, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
const director = client(),
  first = client(),
  second = client(),
  visitor = client();
async function ok(result) {
  const { data, error } = await result;
  if (error) throw new Error(error.message);
  return data;
}
const call = (who, action, arg) =>
  who.functions.invoke("mesa", { body: { action, ...arg } });

await ok(director.auth.signInWithPassword({ email, password }));
const character = await ok(
  director.rpc("create_character", {
    p_name: "Teste " + randomUUID().slice(0, 8),
  }),
);
const other = await ok(
  director.rpc("create_character", { p_name: "Outro personagem de teste" }),
);
assert.ok((await visitor.from("characters").select("*")).error);
await Promise.all([
  ok(first.auth.signInAnonymously()),
  ok(second.auth.signInAnonymously()),
]);
assert.deepEqual(await ok(first.from("characters").select("*")), []);
const invitation = await ok(call(director, "issue", { character }));
const claim = await Promise.all(
  [first, second].map((c) => call(c, "redeem", { token: invitation.token })),
);
assert.equal(
  claim.filter((r) => !r.error).length,
  1,
  "Exatamente um resgate deve vencer",
);
const member = claim[0].error ? second : first;
assert.equal((await ok(member.rpc("my_access"))).character_id, character);
const packet = {
  request: randomUUID(),
  params: { step: "mnemosyne", bet: true, count: 7, expected: 0 },
};
const roll = (body) => call(member, "roll", body);
const [a, b] = await Promise.all([ok(roll(packet)), ok(roll(packet))]);
assert.equal(a.event.id, b.event.id);
assert.ok(
  (await roll({ ...packet, params: { ...packet.params, count: 4 } })).error,
);
assert.ok(
  (await roll({
    request: randomUUID(),
    params: { step: "coin", expected: a.event.seq, side: "cara" },
  })).error,
);
const own = await ok(director.rpc("roll_feed"));
assert.ok(
  (await call(director, "roll", {
    request: randomUUID(),
    params: {
      step: "free",
      roll: a.event.roll_id,
      expected: own.mine?.seq ?? 0,
    },
  })).error,
);
const compete = () =>
  roll({
    request: randomUUID(),
    params: { step: "d6", count: 1, expected: a.event.seq },
  });
const race = await Promise.all([compete(), compete()]);
assert.equal(race.filter((r) => !r.error).length, 1);
const feed = await ok(member.rpc("roll_feed"));
assert.equal(feed.mine.result.kind, "d6");
assert.ok((await member.from("roll_events").insert({ step: "fake" })).error);
assert.ok(
  (await member.rpc("roll_command", {
    p_actor: a.event.actor,
    p_params: packet.params,
    p_request: randomUUID(),
    p_result: {},
  })).error,
);
assert.equal((await ok(roll(packet))).event.id, a.event.id);
console.log("PASS replay, competing commands, authorship, permissions");
const spinId = randomUUID();
const ready = (client, p_cancel = false, p_id = spinId) =>
  client.rpc("roulette_ready", { p_id, p_cancel, p_amount: 6 });
const spinPacket = {
  request: spinId,
  params: { step: "roulette", count: 6, expected: feed.mine.seq },
};
assert.ok((await roll(spinPacket)).error);
await ok(ready(member));
assert.ok((await ready(director, false, randomUUID())).error);
assert.equal((await ok(director.rpc("roll_feed"))).call.id, spinId);
await ok(ready(director, true));
assert.ok((await roll(spinPacket)).error);
spinPacket.request = randomUUID();
await ok(ready(member, false, spinPacket.request));
const [s1, s2] = await Promise.all([
  ok(roll(spinPacket)),
  ok(roll(spinPacket)),
]);
assert.equal(s1.event.id, s2.event.id);
assert.equal(s1.event.duration, 5000);
assert.equal(s1.event.result.failed, true);
assert.equal((await ok(director.rpc("roll_feed"))).call, null);
console.log("PASS chamada, concorrência, cancelamento e recibo único");
