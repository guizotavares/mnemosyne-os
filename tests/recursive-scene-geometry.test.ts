import { test } from "node:test";
import assert from "node:assert/strict";
import { fromRows, move } from "../src/recursiveSceneLayout.ts";
import { projectGeometry } from "../src/recursiveSceneGeometry.ts";
test("local stack fills space independently of taller neighboring card",()=>{
  const tree=move(fromRows([["a","b"],["c"]]),"c","a","below");
  const result=projectGeometry(tree,814,id=>id==="b"?300:50);
  assert.deepEqual(result.blocks.a,{x:0,y:0,width:400,height:50});
  assert.deepEqual(result.blocks.c,{x:0,y:64,width:400,height:50});
  assert.deepEqual(result.blocks.b,{x:414,y:0,width:400,height:300});
  assert.equal(result.height,300);
});
test("narrow projection stacks cards in tree order",()=>{
  const tree=move(fromRows([["a","b"],["c"]]),"c","a","below");
  const result=projectGeometry(tree,320,()=>50);
  assert.equal(result.blocks.a.y,0);
  assert.equal(result.blocks.c.y,64);
  assert.equal(result.blocks.b.y,128);
  assert.equal(result.height,178);
});
test("empty projection has zero height",()=>{
  assert.equal(projectGeometry(null,800,()=>50).height,0);
});
