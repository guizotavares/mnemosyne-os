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
)
  throw new Error(
    "Configure os dados da mesa de teste local conforme INSTALL.md.",
  );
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
assert.ok(
  (
    await member.rpc("rename_character", {
      p_id: other,
      p_name: "Outro",
      p_version: 1,
    })
  ).error,
);
assert.ok(
  (await member.rpc("create_character", { p_name: "Personagem extra" })).error,
);
assert.ok(
  (
    await member
      .from("characters")
      .update({ name: "Direto" })
      .eq("id", character)
  ).error,
);
assert.ok(
  (await member.schema("mesa_private").from("director_notes").select("*"))
    .error,
);
assert.ok(
  (
    await member
      .schema("mesa_private")
      .from("memberships")
      .update({ role: "director" })
      .eq("character_id", character)
  ).error,
);
assert.ok((await call(member, "issue", { character: other })).error);
const edits = await Promise.all(
  ["Nome A", "Nome B"].map((p_name) =>
    member.rpc("rename_character", { p_id: character, p_version: 1, p_name }),
  ),
);
assert.equal(
  edits.filter((r) => !r.error).length,
  1,
  "A edição concorrente deve respeitar a versão",
);
const replacement = await ok(call(director, "replace", { character }));
assert.deepEqual(await ok(member.from("characters").select("*")), []);
await ok(member.auth.refreshSession());
assert.equal(await ok(member.rpc("my_access")), null);
assert.ok(
  (
    await member.rpc("rename_character", {
      p_id: character,
      p_name: "Encerrado",
      p_version: 2,
    })
  ).error,
);
await ok(call(director, "cancel", { character }));
assert.ok((await call(member, "redeem", { token: replacement.token })).error);
console.log(
  "PASS · sessões, convites concorrentes, RLS, edição concorrente e revogação após renovação",
);
