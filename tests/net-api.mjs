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
const id = randomUUID(), mod = randomUUID();
const nodes = Array.from({ length: 501 }, (_, i) => ({
  id: randomUUID(),
  type: i === 0 ? "entry" : i === 1 ? "ice" : i === 500 ? "entry" : "file",
  name: i === 500 ? "Secreto" : "Nó " + i,
  icon: "gi301",
  color: "#c084fc",
  x: (i % 25) * 288,
  y: Math.floor(i / 25) * 160,
  visible: i !== 500,
  ...(i === 1
    ? { attack: "2", breath: "4", defense: "2 Críticos", effect: "Em alerta" }
    : {}),
  status: "",
}));
const edge = (i, j) => ({
  id: randomUUID(),
  source: nodes[i].id,
  target: nodes[j].id,
  color: "#64dcc2",
  label: i === 500 ? "Secreto" : "Setor " + i,
});
const edges = nodes.slice(1, 500).map((_, i) => edge(i + 1, i));
edges.push(edge(500, 2));
const net = {
  id: mod,
  name: "Rede de teste",
  kind: "net",
  initial: { trace: 0 },
  allow: { trace: [character] },
  nodes,
  edges,
  visible: true,
  hidden: [],
  runners: [character],
};
const save = (v, g = net) =>
  director.rpc("save_scene", {
    p_id: id,
    p_name: "Mapa 500",
    p_version: v,
    p_notes: "Secreto",
    p_modules: [g],
  });
const publish = (v, seq) =>
  director.rpc("publish_scene", { p_id: id, p_version: v, p_seq: seq });
const denied = async (p) => assert.ok((await p).error);
await denied(save(0, { ...net, edges: [edge(2, 2)] }));
await denied(save(0, { ...net, edges: [edge(2, 1), edge(1, 2)] }));
await denied(
  save(0, { ...net, edges: [{ ...edge(2, 1), target: randomUUID() }] }),
);
await denied(save(0, { ...net, nodes: [{ ...nodes[0], color: "url(foo)" }] }));
await denied(save(0, { ...net, edges: [{ ...edges[0], color: "url(foo)" }] }));
await denied(member.rpc("save_scene", {
  p_id: id, p_name: "Mapa 500", p_version: 0, p_notes: "", p_modules: [net],
}));
await ok(save(0));
const preview = await ok(snap(director, id));
assert.equal(preview.modules[0].nodes.length, 500);
assert.equal(preview.modules[0].edges.length, 499);
assert.ok(!JSON.stringify(preview).includes("Secreto"));
await ok(publish(1, preview.seq));
const initial = await ok(snap(member));
const g = initial.modules[0];
assert.equal(g.nodes[0].access, "entry");
assert.equal(g.nodes[0].icon, "gi301");
assert.equal(g.nodes[1].access, "available");
assert.equal(g.nodes[2].access, "locked");
assert.equal(g.edges[0].label, "Setor 1");
assert.equal(g.edges[0].color, "#64dcc2");
assert.equal(g.nodes[1].attack, "2");
assert.equal(g.nodes[1].breath, "4");
assert.equal(g.nodes[1].color, "#c084fc");
assert.ok(!JSON.stringify(g).includes(nodes[500].id));
const act = (
  i,
  who = member,
  ver = 1,
  hacked = true,
  status = null,
  revision = initial.revision,
) =>
  who.rpc("change_network_node", {
    p_module: mod,
    p_node: nodes[i].id,
    p_version: ver,
    p_revision: revision,
    p_hacked: hacked,
    p_status: status,
  });
await denied(act(500));
await denied(act(0));
await denied(act(2));
await denied(act(1, outsider));
const two = await Promise.all([act(1), act(1, director)]);
assert.equal(two.filter((r) => r.error?.code === "40001").length, 1);
assert.equal((await ok(snap(member))).modules[0].nodes[2].access, "available");
await ok(act(1, member, 2, null, "Inativo"));
await ok(act(2));
await ok(
  member.rpc("change_scene_state", {
    p_revision: initial.revision,
    p_module: mod,
    p_field: "trace",
    p_value: 5,
    p_version: 1,
  }),
);
net.runners = [];
edges[0].label = "Teste";
edges[0].color = "#e5be68";
nodes[1].color = "#729de5";
await ok(save(1));
await ok(publish(2, (await ok(snap(member))).seq));
const after = await ok(snap(member));
assert.equal(after.modules[0].nodes[1].status, "Inativo");
assert.equal(after.modules[0].nodes[1].color, "#729de5");
assert.equal(after.modules[0].edges[0].color, "#e5be68");
assert.equal(after.modules[0].nodes[2].access, "hacked");
assert.equal(after.modules[0].states.trace.value, 5);
await denied(act(3, member, 1, true, null, after.revision));
await denied(act(3, director));
await ok(act(3, director, 1, true, null, after.revision));
await ok(act(2, director, 2, false, null, after.revision));
await ok(act(1, director, 3, false, null, after.revision));
const reversed = (await ok(snap(member))).modules[0].nodes;
assert.equal(reversed[2].access, "available");
assert.equal(reversed[3].access, "hacked");
await ok(act(3, director, 2, false, null, after.revision));
assert.equal((await ok(snap(member))).modules[0].nodes[2].access, "locked");
console.log(
  "PASS 500 nodes, colors, labels, visibility, adjacency, roles, races, trace, republish",
);
const control = (who, i, version, key, value = 0) =>
  who.rpc("set_node_control", {
    p_revision: after.revision,
    p_module: mod,
    p_node: nodes[i].id,
    p_version: version,
    p_key: key,
    p_value: value,
  });
await denied(control(member, 2, 3, "available"));
await ok(control(director, 2, 3, "available"));
await denied(control(director, 2, 3, "auto"));
assert.equal((await ok(snap(member))).modules[0].nodes[2].access, "available");
await ok(control(director, 2, 4, "auto"));
assert.equal((await ok(snap(member))).modules[0].nodes[2].access, "locked");
await ok(control(director, 1, 4, "locked"));
assert.equal((await ok(snap(member))).modules[0].nodes[1].access, "locked");
await ok(control(director, 1, 5, "auto"));
await denied(control(director, 1, 6, "health", 5));
await ok(control(director, 1, 6, "health", 3));
assert.equal((await ok(snap(member))).modules[0].nodes[1].marks.health, 3);

const feed = (who) => who.rpc("invasion_feed", { p_module: mod });
await ok(control(director, 1, 7, "alert", 1));
await ok(control(director, 1, 8, "alert", 0));
await ok(act(500, director, 1, null, "Reservado", after.revision));
const visible = await ok(feed(member));
assert.ok(visible.some((row) => row.change === "Alerta do Black ICE ativado"));
assert.ok(visible.some((row) => row.change === "Alerta do Black ICE desativado"));
assert.ok(visible.some((row) => row.change === "Rastreio 0 → 5"));
assert.ok((await ok(feed(director))).some((row) => row.name === "Secreto"));
assert.ok(!visible.some((row) => row.name === "Secreto"));
assert.ok((await feed(visitor)).error);
console.log("PASS invasion log, ICE transitions and hidden node isolation");
