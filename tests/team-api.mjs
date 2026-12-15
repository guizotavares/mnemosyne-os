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
const archive = (who, id, version = 1, flag = true) =>
  who.rpc("archive_character", {
    p_id: id,
    p_version: version,
    p_archive: flag,
  });
const status = async (id) =>
  (await ok(director.rpc("team_admin"))).find((c) => c.id === id).status;
const save = (who, v = 0) =>
  who.rpc("save_sheet", {
    p_id: character,
    p_field: "breath",
    p_value: 9,
    p_version: v,
  });
const read = (who) =>
  ok(who.from("sheet_fields").select("*").eq("character_id", character));
assert.ok((await member.rpc("team_admin")).error);
assert.ok((await archive(member, character)).error);
assert.equal(await status(character), "linked");
await ok(save(member));
const pending = await ok(call(director, "issue", { character: other }));
assert.equal(await status(other), "invited");
await ok(archive(director, other));
assert.ok((await call(director, "issue", { character: other })).error);
assert.ok(
  (await call(member === first ? second : first, "peek", {
    token: pending.token,
  })).error,
);
await ok(archive(director, other, 2, false));
assert.equal(await status(other), "open");
assert.ok(
  (await call(member === first ? second : first, "redeem", {
    token: pending.token,
  })).error,
);
await ok(archive(director, character));
assert.equal(await status(character), "archived");
assert.equal(await ok(member.rpc("my_access")), null);
assert.deepEqual(await read(member), []);
assert.deepEqual(await read(director), []);
assert.ok((await save(member, 1)).error);
assert.ok((await save(director, 1)).error);
assert.ok((await archive(director, character, 1, false)).error);
await ok(archive(director, character, 2, false));
assert.equal((await read(director))[0].value, 9);
assert.equal(await status(character), "open");
assert.equal(await ok(member.rpc("my_access")), null);
console.log(
  "PASS team archive, restoration, ownership, invitation revocation, preserved data",
);
