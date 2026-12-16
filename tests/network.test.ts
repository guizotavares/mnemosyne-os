import { test } from "node:test";
import assert from "node:assert/strict";
import {
  cloneGraph,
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
