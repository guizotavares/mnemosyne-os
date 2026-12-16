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
const write = (client, field, value, version = 0, id = character) =>
  client.rpc("save_sheet", {
    p_id: id,
    p_field: field,
    p_value: value,
    p_version: version,
  });
const read = (client, id = character) =>
  ok(client.from("sheet_fields").select("*").eq("character_id", id));
for (
  const [k, v] of [
    ["breath", 13],
    ["hero", -1],
    ["stat04", -1],
    ["limit", 13],
    ["age", "teste"],
    ["shield", { loss: 5 }],
    ["role", "director"],
    ["armor", { role: true }],
    ["weapon:" + randomUUID(), { reserve: -1 }],
  ]
) {
  const result = await write(member, k, v);
  assert.ok(result.error, k);
}
assert.equal((await write(member, "hero", 1, 0, other)).error.code, "42501");
assert.ok(
  (await member.from("sheet_fields").insert({
    character_id: other,
    field: "hero",
    value: 1,
  })).error,
);
const concurrent = await Promise.all([
  write(member, "hero", 2),
  write(director, "hero", 0),
]);
assert.equal(concurrent.filter((x) => x.error?.code === "40001").length, 1);
await ok(write(member, "hero", 0, 1));
await ok(write(director, "instability", 14));
await ok(write(member, "limit", 7));
await ok(write(member, "breath", 12));
await ok(write(member, "stat23", 3));
await ok(write(member, "shield", { loss: 6, armored: true }));
const keyId = "weapon:" + randomUUID();
await ok(
  write(member, keyId, {
    name: "Teste",
    loaded: true,
    reserve: 2,
    unit: "Pentes",
  }),
);
await ok(write(member, keyId, null, 1));
assert.ok((await write(member, keyId, {}, 2)).error);
const restoreCard = (p_id, p_value = { name: "Recuperado" }) =>
  member.rpc("restore_card", { p_id, p_field: keyId, p_version: 2, p_value });
assert.equal((await restoreCard(other)).error.code, "42501");
assert.ok((await restoreCard(character, { role: true })).error);
const recovered = await ok(restoreCard(character));
assert.equal(recovered.version, 3);
assert.equal(recovered.field, keyId);
assert.equal((await restoreCard(character)).error.code, "40001");
const fields = await read(director);
assert.equal(fields.find((r) => r.field === "instability").value, 14);
assert.equal(fields.find((r) => r.field === "hero").value, 0);
await ok(write(member, "hero", 5, 2));
await ok(write(member, "breathMax", 14));
await ok(write(member, "breath", 14, 1));
await ok(write(member, "breathMax", 10, 1));
assert.equal((await read(member)).find((r) => r.field === "breath").value, 10);
const request = randomUUID(),
  backup = {
    format: "mnemosyne-ficha-v1",
    name: "Cópia",
    fields: { hero: 5, breathMax: 14, breath: 14, limit: 10, instability: 11 },
  };
const restore = (who, p_backup = backup) =>
  who.rpc("restore_sheet", { p_request: request, p_backup });
assert.ok((await restore(member)).error);
assert.ok(
  (await restore(director, { ...backup, fields: { role: "director" } })).error,
);
const restored = await ok(restore(director));
assert.equal(await ok(restore(director)), restored);
assert.deepEqual(
  Object.fromEntries(
    (await read(director, restored)).map((r) => [r.field, r.value]),
  ),
  backup.fields,
);
assert.deepEqual(await read(member === first ? second : first), []);
await ok(call(director, "disconnect", { character }));
assert.deepEqual(await read(member), []);
assert.ok((await write(member, "limit", 1, 1)).error);
console.log(
  "PASS permissions, conflict, resources, validation, removal, revocation",
);
