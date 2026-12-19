import { test } from "node:test";
import assert from "node:assert/strict";
import { decodeLayout } from "../src/sceneLayoutStorage.ts";
import { fromRows, leaf, move, ids } from "../src/recursiveSceneLayout.ts";
import { resolveLayout } from "../src/sceneLayout.ts";
test("valid recursive layout survives serialization",()=>{
 const tree=move(fromRows([["a","b"],["c"]]),"c","a","below");
 const value={version:1,tree,dividers:{},collapsed:[]};
 assert.deepEqual(decodeLayout(JSON.parse(JSON.stringify(value))),{...value,dividerColors:{}});
});
test("invalid versions and duplicate IDs are rejected",()=>{
 assert.equal(decodeLayout({version:2,tree:null,dividers:{}}),undefined);
 assert.equal(decodeLayout({version:1,tree:{kind:"vertical",children:[leaf("a"),leaf("a")]},dividers:{}}),undefined);
});
test("nested vertical dividers are preserved",()=>{
 const tree=move(fromRows([["a","b"],["divider:x"]]),"divider:x","b","above","local",new Set(["divider:x"]));
 const value={version:1,tree,dividers:{"divider:x":"X"},dividerColors:{},collapsed:[]};
 assert.deepEqual(decodeLayout(value),value);
});
test("old v1 layouts default to expanded sections and preserve the original tree", () => {
 const tree=fromRows([["divider:x"],["b","a"],["c"]]);
 const previous={version:1,tree,dividers:{"divider:x":"X"}};
 const restored=decodeLayout(previous)!;
 assert.deepEqual(restored,{...previous,dividerColors:{},collapsed:[]});
 assert.deepEqual(resolveLayout([{ids:["a","b","c"]}],restored).tree,tree);
 assert.deepEqual(decodeLayout({...previous, collapsed:["divider:x"]})?.collapsed,["divider:x"]);
 assert.equal(decodeLayout({...previous,collapsed:["a"]}),undefined);
});

test("divider palette survives shared layout decoding and rejects invalid or orphan colors", () => {
 const id = "divider:00000000-0000-4000-8000-000000000000";
 const tree = fromRows([[id], ["a", "b"]]);
 const dividers = {[id]: "Combat"};
 const value = {version:1,tree,dividers,dividerColors:{[id]:"#7dcb99"},collapsed:[]};
 assert.deepEqual(decodeLayout(value),value);
 assert.equal(decodeLayout({...value,dividerColors:{[id]:"red"}}),undefined);
 assert.equal(decodeLayout({...value,dividerColors:{"divider:orphan":"#7dcb99"}}),undefined);
 assert.deepEqual(decodeLayout({...value,dividerColors:undefined})?.dividerColors,{});
});
