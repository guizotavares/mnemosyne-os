import { test } from "node:test";
import assert from "node:assert/strict";
import { markerBox, sceneDragTarget, type Box, type Zone } from "../src/sceneDragTargets.ts";
const box = (left: number, top: number, right: number, bottom: number): Box => ({left,top,right,bottom});
const board = box(0,100,600,540), dock = box(0,30,600,80);
const zones: Zone[] = [
 {key:"enemy",row:"0",rect:box(0,100,290,450)},
 {key:"net",row:"0",rect:box(310,100,600,200)},
 {key:"hack",row:"0",rect:box(310,215,600,305)},
 {key:"goal",row:"0",rect:box(310,320,600,420)},
 {key:"note",row:"1",rect:box(0,470,600,540)},
];
const at = (id:string, x:number, y:number, fromDock=false) => sceneDragTarget({id,x,y,fromDock,board,dock,zones});
test("dock and scene use precisely the same local insertion",()=>{
 const expected = {kind:"insert",key:"hack",side:"above",scope:"local"};
 assert.deepEqual(at("note",455,216)?.drop, expected);
 assert.deepEqual(at("archived",455,216,true)?.drop, expected);
 assert.deepEqual(markerBox(at("archived",455,216,true)!),box(310,213,600,217));
});
test("root-row marker spans the actual root row, never a nested card edge",()=>{
 const m = at("archived",150,88,true)!;
 assert.deepEqual(m.drop,{kind:"insert",key:"enemy",side:"above",scope:"row"});
 assert.deepEqual(markerBox(m),box(0,98,600,102));
 const nested = at("archived",455,203,true)!;
 assert.equal(nested.drop.kind,"insert");
 assert.equal(nested.drop.kind === "insert" && nested.drop.scope,"local");
});
test("dock accepts modules, but not dividers or other dock entries",()=>{
 assert.deepEqual(at("enemy",100,50)?.drop,{kind:"dock"});
 assert.equal(at("divider:one",100,50),undefined);
 assert.equal(at("archived",100,50,true),undefined);
});
test("no self insertion, off-board drop or invalid lateral divider target",()=>{
 assert.equal(at("enemy",140,275),undefined);
 assert.equal(at("note",900,200),undefined);
 assert.equal(at("divider:one",2,275),undefined);
});
test("empty board accepts a dock entry without requiring an existing target",()=>{
 const base={id:"archived",x:200,y:150,board,dock,zones:[]};
 assert.deepEqual(sceneDragTarget({...base,fromDock:true})?.drop,{kind:"restore"});
 assert.equal(sceneDragTarget({...base,fromDock:false}),undefined);
});
