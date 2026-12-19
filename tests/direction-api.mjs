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
const director = client();
async function ok(result) {
  const { data, error } = await result;
  if (error) throw new Error(error.message);
  return data;
}
const call = (who, action, arg) =>
  who.functions.invoke("mesa", { body: { action, ...arg } });

await ok(director.auth.signInWithPassword({ email, password }));
const player = client();
await ok(player.auth.signInAnonymously());
const character = await ok(
  director.rpc("create_character", {
    p_name: "Vigia " + randomUUID().slice(0, 6),
  }),
);
const { token } = await ok(call(director, "issue", { character }));
await ok(call(player, "redeem", { token }));
const scene = randomUUID();
const meter = {
  id: randomUUID(),
  kind: "counter",
  capacity: 6,
  color: "#a213bc",
  name: "Alarme",
  down: false,
  visible: false,
  notes: "reservado",
  hidden: [],
  allow: { count: [character] },
  initial: { count: 1 },
};
const text = {
  ...meter,
  id: randomUUID(),
  name: "Anotações",
  kind: "text",
  visible: true,
  description: "Ponte",
  allow: {},
  initial: {},
};
const snapshot = (who = director) => ok(who.rpc("scene_snapshot"));
const save = (v, modules) =>
  ok(
    director.rpc("save_scene", {
      p_id: scene,
      p_version: v,
      p_name: "Distrito 11",
      p_notes: "Privado",
      p_modules: modules,
    }),
  );
await save(0, [meter]);
await ok(
  director.rpc("publish_scene", {
    p_id: scene,
    p_version: 1,
    p_seq: (await snapshot()).seq,
  }),
);
assert.equal((await snapshot(player)).modules.length, 0);
const reveal = async (who, p_visible) =>
  who.rpc("reveal_module", {
    p_revision: (await snapshot()).revision,
    p_module: meter.id,
    p_visible,
  });
assert.ok((await reveal(player, true)).error);
const change = async () =>
  player.rpc("change_scene_state", {
    p_revision: (await snapshot()).revision,
    p_module: meter.id,
    p_field: "count",
    p_value: 3,
    p_version: 1,
  });
assert.ok((await change()).error);
await ok(reveal(director, true));
await ok(change());
await ok(reveal(director, false));
assert.equal((await snapshot(player)).modules.length, 0);
await save(1, [meter, { ...text, id: randomUUID(), name: "segredo" }]);
await ok(
  director.rpc("add_scene_ally", {
    p_revision: (await snapshot()).revision,
    p_module: text,
  }),
);
await ok(reveal(director, true));
const published = await snapshot(player);
assert.equal(published.modules.length, 2);
assert.equal(published.modules[0].states.count.value, 3);
assert.ok(!/reservado|segredo|Privado/.test(JSON.stringify(published)));
assert.ok((await player.rpc("models")).error);
const id = randomUUID();
const oldFolder = "Distrito " + id, oldTag = "Cena " + id;
let models = await ok(
  director.rpc("models", {
    p_action: "add",
    p_data: { id, name: "Contador", item: meter, folder: oldFolder, tags: oldTag },
  }),
);
const item = models.find((m) => m.id === id);
models = await ok(
  director.rpc("models", {
    p_action: "edit",
    p_data: { ...item, favorite: true, folder: "", tags: "perigo, pista" },
  }),
);
assert.equal(models.find((m) => m.id === id).favorite, true);
const catalog = await ok(director.rpc("model_catalog"));
assert.ok(catalog.folders.includes(oldFolder));
assert.ok(catalog.tags.includes(oldTag));
assert.ok(["perigo", "pista"].every((tag) => catalog.tags.some((t) => t.toLowerCase() === tag)));
assert.ok((await player.rpc("model_catalog")).error);
assert.ok(
  (await director.rpc("models", { p_action: "edit", p_data: item })).error,
);
assert.equal((await snapshot(player)).modules[0].states.count.value, 3);
console.log(
  "PASS visibilidade no servidor, recusa de edição oculta, estado preservado, improvisação, rascunho privado, modelos e versões",
);

const source = (who, p_current, p_revision = published.revision) =>
  who.rpc("module_source", { p_revision, p_current, p_module: meter.id });
assert.equal((await source(player, true)).error.code, "42501");
assert.equal((await source(director, true, 0)).error.code, "40001");
const initial = await ok(source(director, false));
const current = await ok(source(director, true));
assert.equal(initial.initial.count, 1);
assert.equal(current.initial.count, 3);
assert.deepEqual(current.allow, {});
const copy = { ...current, id: randomUUID(), name: "Alarme duplicado" };
await ok(
  director.rpc("add_scene_ally", {
    p_revision: published.revision,
    p_module: copy,
  }),
);
const copied = await snapshot(player);
assert.equal(
  copied.modules.find((m) => m.id === copy.id).states.count.value,
  3,
);
assert.equal(
  copied.modules.find((m) => m.id === copy.id).states.count.edit,
  false,
);
assert.equal(
  copied.modules.find((m) => m.id === meter.id).states.count.edit,
  true,
);
console.log(
  "PASS independent live and initial module copies without access grants",
);
