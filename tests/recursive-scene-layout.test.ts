import { test } from "node:test";
import assert from "node:assert/strict";
import { fromRows, ids, leaf, move, reconcile } from "../src/recursiveSceneLayout.ts";

test("recursive migration preserves row order and deduplicates", () => {
  assert.deepEqual(ids(fromRows([["a","b"],["b","c"]])),["a","b","c"]);
  assert.equal(fromRows([]),null);
});
test("local vertical insertion creates an independent column", () => {
  const original = fromRows([["a","b"],["c"]]);
  const snapshot = JSON.stringify(original);
  assert.deepEqual(move(original,"c","a","below"),{kind:"horizontal",children:[{kind:"vertical",children:[leaf("a"),leaf("c")]},leaf("b")]});
  assert.equal(JSON.stringify(original),snapshot);
});
test("global vertical insertion creates a full width row", () => {
  const original = fromRows([["a","b"],["c"]]);
  assert.deepEqual(move(original,"c","a","above","row"),fromRows([["c"],["a","b"]]));
});
test("invalid moves preserve identity", () => {
  const tree = fromRows([["a","b"]]);
  assert.equal(move(tree,"a","a","left"),tree);
  assert.equal(move(tree,"a","missing","above"),tree);
  assert.equal(move(tree,"missing","a","above"),tree);
});
test("reconciliation removes missing leaves and appends new modules", () => {
  assert.deepEqual(reconcile(fromRows([["a","b"]]),["b","c"]),fromRows([["b"],["c"]]));
});
test("divider cannot be inserted laterally", () => {
  const tree = fromRows([["a"],["divider"]]);
  assert.equal(move(tree,"divider","a","left","local",new Set(["divider"])),tree);
});
test("repeated moves never lose or duplicate a leaf", () => {
  let tree = fromRows([["a","b","c"],["d","e"],["f"]]);
  for (const a of ["a","b","c","d","e","f"]) for (const b of ["a","b","c","d","e","f"]) for (const side of ["left","right","above","below"] as const) {
    tree = move(tree,a,b,side);
    assert.deepEqual(ids(tree).sort(),["a","b","c","d","e","f"]);
  }
});

test("redundant horizontal nesting collapses after removing a fourth card",()=>{
 const tree = {kind:"horizontal" as const,children:[{kind:"horizontal" as const,children:[leaf("a"),leaf("b")]},leaf("c"),leaf("d")]};
 assert.deepEqual(reconcile(tree,["a","b","c"]),fromRows([["a","b","c"]]));
});
test("three enemies and a separate image companion row retain independent widths",()=>{
 const tree=fromRows([["e1","e2","e3"],["image"],["npc"]]);
 assert.deepEqual(move(tree,"npc","image","right"),fromRows([["e1","e2","e3"],["image","npc"]]));
});
