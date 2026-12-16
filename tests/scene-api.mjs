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
const outsider = first === member ? second : first;
const snap = (who, preview = null) =>
  who.rpc("scene_snapshot", { p_preview: preview });
const scene = randomUUID(), next = randomUUID();
const make = (kind, name, initial) => ({
  kind,
  id: randomUUID(),
  name,
  initial,
  visible: true,
  hidden: [],
  allow: {},
  notes: "SECRET notes",
});
const chase = {
  ...make("chase", "Rota", { progress: 0, speed: 2 }),
  goal: 11,
  hidden: ["progress"],
  allow: { progress: [character], speed: [character] },
};
const enemy = {
  icon: "gi88",
  ...make("enemy", "Guarda", { breath: 0, status: "Ativo" }),
  capacity: 8,
  defense: "SECRET enemy",
  hidden: ["defense", "ability"],
  abilities: [{ name: "SECRET", effect: "SECRET enemy" }],
};
const target = {
  ...make("hack", "Sensor", { status: "" }),
  subject: "Sistema",
  cost: "2 RAM",
  icon: "◎",
  allow: { status: [character] },
};
const hidden = {
  ...make("hack", "SECRET card", { status: "SECRET status" }),
  visible: false,
  allow: { status: [character] },
};
const mods = [chase, enemy, target, hidden];
const save = (who, id, version, modules) =>
  who.rpc("save_scene", {
    p_id: id,
    p_version: version,
    p_name: id === scene ? "Rota" : "Outra",
    p_notes: "SECRET draft",
    p_modules: modules,
  });
const publish = (who, id, version, seq) =>
  who.rpc("publish_scene", { p_id: id, p_version: version, p_seq: seq });
const change = (who, m, key, value, version = 1, revision = live.revision) =>
  who.rpc("change_scene_state", {
    p_revision: revision,
    p_module: m.id,
    p_field: key,
    p_value: value,
    p_version: version,
  });
const denied = async (task) => assert.ok((await task).error);
await denied(snap(outsider));
await denied(snap(visitor));
await denied(member.rpc("scene_library"));
await denied(save(member, scene, 0, mods));
await denied(member.from("scene_drafts").select("*"));
await denied(
  member.from("scene_signal").update({ seq: 0 }).eq("singleton", true),
);
await denied(save(director, scene, 0, [{ ...chase, goal: 19 }]));
await ok(save(director, scene, 0, mods));
await ok(save(director, next, 0, []));
await denied(snap(member, scene));
const preview = await ok(snap(director, scene));
assert.ok(!JSON.stringify(preview).includes("SECRET"));
assert.equal(preview.draftVersion, 1);
const seq = preview.seq;
await denied(publish(member, scene, 1, seq));
await ok(publish(director, scene, 1, seq));
const live = await ok(snap(member));
assert.equal(live.modules.length, 3);
assert.equal(live.modules[2].icon, "◎");
assert.equal(live.modules[2].cost, undefined);
assert.equal(live.modules[2].subject, undefined);
assert.equal(live.modules[1].abilities, undefined);
assert.equal(live.modules[1].icon, "gi88");
assert.ok(!JSON.stringify(live).includes("SECRET"));
assert.ok(!("source" in live));
assert.ok(!("draftVersion" in live || "unpublished" in live));
assert.equal((await ok(snap(director))).unpublished, false);
assert.equal(live.modules[0].states.progress, undefined);
assert.equal(live.modules[0].states.speed.max, 6);
assert.equal(live.modules[1].states.breath.edit, false);
assert.equal((await ok(snap(director))).modules[0].states.progress.max, 11);
await denied(change(member, chase, "progress", 4));
await denied(change(member, chase, "speed", 7));
await denied(change(member, enemy, "breath", 4));
await denied(change(member, hidden, "status", "X"));
await denied(change(member, target, "defense", "X"));
await denied(change(member, target, "status", { hack: "X" }));
const pair = await Promise.all([
  change(member, chase, "speed", 5),
  change(director, chase, "speed", 5),
]);
assert.equal(pair.filter((x) => x.error?.code === "40001").length, 1);
await ok(change(member, target, "status", "Ativo"));
await ok(change(director, enemy, "breath", 6));
target.name = "Sensor B";
await ok(save(director, scene, 1, mods));
await denied(save(director, scene, 1, mods));
assert.equal((await ok(snap(director))).unpublished, true);
assert.equal((await ok(snap(director, scene))).draftVersion, 2);
const state = await ok(snap(member));
assert.equal(state.modules[2].name, "Sensor");
await denied(publish(director, scene, 2, live.seq));
await ok(publish(director, scene, 2, state.seq));
const fresh = await ok(snap(member));
assert.equal(fresh.modules[2].name, "Sensor B");
assert.equal(fresh.modules[2].states.status.value, "Ativo");
assert.equal(fresh.modules[0].states.speed.value, 5);
await denied(change(member, chase, "speed", 2, 2));
enemy.capacity = 3;
await ok(save(director, scene, 2, mods));
await denied(publish(director, scene, 3, fresh.seq));
assert.deepEqual(await ok(snap(member)), fresh);
await ok(publish(director, next, 1, fresh.seq));
assert.deepEqual((await ok(snap(member))).modules, []);
const remove = (who, id, version, seq = null) =>
  who.rpc("delete_scene", { p_id: id, p_version: version, p_live_seq: seq });
const active = await ok(snap(director));
await denied(remove(member, scene, 3));
await denied(remove(director, scene, 2));
await ok(remove(director, scene, 3));
await denied(remove(director, scene, 3));
await denied(remove(director, next, 1));
await denied(remove(director, next, 1, active.seq - 1));
await denied(remove(member, next, 1, active.seq));
assert.deepEqual(await ok(snap(director)), active);
await ok(remove(director, next, 1, active.seq));
assert.equal((await ok(snap(member))).revision, active.revision + 1);
assert.equal((await ok(snap(director))).source, undefined);
assert.ok(!(await ok(director.rpc("scene_library"))).some(d => [scene,next].includes(d.id)));
await ok(call(director, "disconnect", { character }));
await denied(snap(member));
console.log(
  "PASS scenes: snapshots, secrets, role checks, per-state authorization, races, rollback, stale requests, name-only publication, revocation",
);
