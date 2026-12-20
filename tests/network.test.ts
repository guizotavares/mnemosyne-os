import { test } from "node:test";
import assert from "node:assert/strict";
import {
  cloneGraph,
  defaultNodeColor,
  DEFAULT_EDGE_COLOR,
  LOCKED_NODE_COLOR,
  nodeAccent,
  nodeTrackColor,
  types,
  type Point,
  point,
  searchNodes,
} from "../src/networkModel.ts";

test("Busca de rede inclui estado livre, acesso e tipo, mesmo sem acento", () => {
  const ice: Point = {
    ...point("ice", 0, 0),
    name: "Guardiã",
    status: "Em vigília",
    access: "available",
  };
  const file: Point = {
    ...point("file", 288, 0),
    name: "Extrato",
    access: "locked",
  };
  const all = [ice, file];
  for (const text of ["GUARDIA", " vigilia  ", "acessivel", "Black ICE"]) {
    assert.deepEqual(searchNodes(all, text), [ice]);
  }
  assert.deepEqual(searchNodes(all, "Bloqueado"), [file]);
  assert.deepEqual(searchNodes(all, ""), all);
  assert.deepEqual(searchNodes(all, "Hackeado"), []);
});

test("Nós sem título são localizáveis mesmo depois de trocar a seleção", () => {
  const noName = { ...point("node", 0, 0), name: "  ", visible: false };
  const all = [point("entry", 0, 0), noName];
  assert.deepEqual(searchNodes(all, "sem titulo"), [noName]);
  assert.deepEqual(searchNodes(all, "privado"), [noName]);
});

test("Duplicar rede preserva topologia e estilo sem reutilizar IDs ou permissões", () => {
  const nodes = [point("entry", 0, 0), point("ice", 288, 0)];
  const edge = {
    source: nodes[0].id,
    target: nodes[1].id,
    id: crypto.randomUUID(),
    label: "Leste",
    color: "#efcc31",
  };
  nodes[1].controls = [{ id: crypto.randomUUID(), label: "Trava", max: 1 }];
  nodes[1].marks = { health: 1 };
  const copy = cloneGraph({ nodes, edges: [edge] });
  assert.notEqual(copy.edges[0].id, edge.id);
  assert.notEqual(copy.nodes[0].id, nodes[0].id);
  assert.notEqual(copy.nodes[1].id, nodes[1].id);
  assert.deepEqual(copy.edges[0], {
    ...edge,
    id: copy.edges[0].id,
    source: copy.nodes[0].id,
    target: copy.nodes[1].id,
  });
  assert.deepEqual(copy.runners, []);
  assert.notEqual(copy.nodes[1].controls![0].id, nodes[1].controls[0].id);
  assert.equal(copy.nodes[1].marks, undefined);
  copy.nodes[1].controls![0].label = "Outra trava";
  assert.equal(nodes[1].controls[0].label, "Trava");
});


test("Paleta NET restaura o padrão de cada tipo e preserva o estado bloqueado", () => {
  for (const type of Object.keys(types) as Point["type"][]) {
    const n = point(type, 0, 0);
    assert.equal(n.color, defaultNodeColor(type));
    const custom = { ...n, color: "#7dcb99" };
    for (const access of ["entry", "hacked", "available"] as const) {
      assert.equal(nodeAccent({ ...custom, access }), "#7dcb99");
    }
    assert.equal(nodeAccent({ ...custom, access: "locked" }), LOCKED_NODE_COLOR);
    assert.equal(nodeAccent({ ...custom, access: "locked", visible: false }), "#7dcb99");
    assert.equal(nodeAccent({ ...n, color: "url(foo)" }), defaultNodeColor(type));
    assert.equal(custom.color, "#7dcb99");
  }
  assert.match(DEFAULT_EDGE_COLOR, /^#[0-9a-f]{6}$/);
});

test("Cores NET permanecem no JSON e em cópias sem alterar mecânicas", () => {
  const entry = point("entry", 0, 0);
  const ice: Point = { ...point("ice", 300, 0), color: "#729de5", health: 4, attack: "2", access: "locked", marks: { health: 2, alert: 1 } };
  const edge = { id: crypto.randomUUID(), source: entry.id, target: ice.id, color: "#e5be68", label: "Ponte" };
  const graph = { nodes: [entry, ice], edges: [edge] };
  const serialized = JSON.parse(JSON.stringify(graph));
  assert.deepEqual(serialized, graph);
  const copy = cloneGraph(serialized);
  assert.equal(copy.nodes[1].color, "#729de5");
  assert.equal(copy.nodes[1].health, 4);
  assert.equal(copy.nodes[1].attack, "2");
  assert.equal(copy.nodes[1].marks, undefined);
  assert.equal(copy.nodes[1].access, undefined);
  assert.equal(copy.edges[0].color, "#e5be68");
  assert.equal(graph.nodes[1].marks?.health, 2);
});

test("Black ICE e seu contador duplicam caixas e ações independentes sem as marcas ao vivo", () => {
  const ice = point("ice", 0, 0);
  ice.specialBreath = [1, 3];
  ice.abilities = [{ name: "Disparo", effect: "Dano", cost: 3 }];
  ice.controls = [{ id: crypto.randomUUID(), label: "Trava", max: 5, specialBreath: [4],
    abilities: [{ name: "Bloquear", effect: "Negar", cost: 2 }] }];
  ice.marks = { health: 2 };
  const copy = cloneGraph({ nodes: [ice], edges: [] }).nodes[0];
  assert.equal(copy.marks, undefined);
  assert.notEqual(copy.controls![0].id, ice.controls[0].id);
  copy.controls![0].abilities![0].cost = 0;
  copy.controls![0].specialBreath!.push(5);
  copy.abilities![0].name = "Outra";
  copy.specialBreath!.pop();
  assert.equal(ice.controls[0].abilities![0].cost, 2);
  assert.deepEqual(ice.controls[0].specialBreath, [4]);
  assert.equal(ice.abilities[0].name, "Disparo");
  assert.deepEqual(ice.specialBreath, [1, 3]);
});

test("Barras NET herdam a cor, preservam overrides e respeitam bloqueio", () => {
  const ice = { ...point("ice", 0, 0), color: "#aabbcc", trackColor: "#123456" };
  const control = { id: crypto.randomUUID(), label: "Trava", max: 4 };
  assert.equal(nodeTrackColor(ice, control), "#aabbcc");
  assert.equal(nodeTrackColor({ ...ice, color: "#abcdef" }, control), "#abcdef");
  assert.equal(nodeTrackColor(ice, ice), "#123456");
  assert.equal(nodeTrackColor(ice, { trackColor: "invalid" }), "#aabbcc");
  const locked = { ...ice, access: "locked" as const };
  assert.equal(nodeTrackColor(locked, ice), LOCKED_NODE_COLOR);
  assert.equal(nodeTrackColor(locked, ice, true), "#123456");
});

test("Cópias de rede preservam cores individuais e restauração é ausência de override", () => {
  const ice: Point = { ...point("ice", 0, 0), trackColor: "#123456", controls: [
    { id: crypto.randomUUID(), label: "Trava", max: 4, trackColor: "#334455" },
  ] };
  const copy = cloneGraph({ nodes: [ice], edges: [] }).nodes[0];
  assert.equal(copy.trackColor, "#123456");
  assert.equal(copy.controls![0].trackColor, "#334455");
  delete copy.controls![0].trackColor;
  assert.equal(nodeTrackColor(copy, copy.controls![0]), copy.color);
  assert.equal(ice.controls![0].trackColor, "#334455");
});
