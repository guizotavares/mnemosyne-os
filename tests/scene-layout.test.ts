import { test } from "node:test";
import assert from "node:assert/strict";
import { fromRows, ids } from "../src/recursiveSceneLayout.ts";
import { addDivider, beginLayout, collapsedMembers, moveBlock, recordLayout, redoLayout, removeDivider, resolveLayout, sectionMembers, toggleDivider, undoLayout } from "../src/sceneLayout.ts";

const groups = [{ ids: ["a", "b", "c"] }, { ids: ["d", "e"] }];
const initial = resolveLayout(groups);

test("automatic starting tree preserves the original two-card rows", () => {
  assert.deepEqual(initial.tree, fromRows([["a", "b"], ["c"], ["d", "e"]]));
  assert.deepEqual(resolveLayout(groups, initial), initial);
});

test("section membership follows root rows, preserving nested columns", () => {
  let layout = addDivider(initial, "divider:one", "Combat");
  layout = moveBlock(layout, "divider:one", "a", "above", "row");
  layout = addDivider(layout, "divider:two", "Investigation");
  layout = moveBlock(layout, "divider:two", "d", "above", "row");
  layout = moveBlock(layout, "c", "a", "below");
  assert.deepEqual([...sectionMembers(layout)], [
    ["divider:one", ["a", "c", "b"]],
    ["divider:two", ["d", "e"]],
  ]);
  const collapsed = toggleDivider(layout, "divider:one");
  assert.deepEqual([...collapsedMembers(collapsed)], ["a", "c", "b"]);
  assert.equal(collapsed.tree, layout.tree);
  assert.deepEqual(toggleDivider(collapsed, "divider:one"), layout);
});

test("moving and deleting boundaries never deletes cards", () => {
  let layout = addDivider(initial, "divider:x");
  layout = moveBlock(layout, "divider:x", "d", "above", "row");
  layout = toggleDivider(layout, "divider:x");
  assert.deepEqual([...collapsedMembers(layout)], ["d", "e"]);
  layout = moveBlock(layout, "a", "divider:x", "below");
  assert.deepEqual([...collapsedMembers(layout)], ["a", "d", "e"]);
  const removed = removeDivider(layout, "divider:x");
  assert.deepEqual(ids(removed.tree).sort(), ["a", "b", "c", "d", "e"]);
  assert.deepEqual(removed.collapsed, []);
  assert.deepEqual(removed.dividers, {});
});

test("empty and consecutive sections are independently collapsible", () => {
  const layout = addDivider(addDivider(initial, "divider:a"), "divider:b");
  assert.deepEqual([...sectionMembers(layout)], [["divider:a", []], ["divider:b", []]]);
  assert.deepEqual([...collapsedMembers(toggleDivider(layout, "divider:a"))], []);
});

test("module reconciliation retains the layout and appends new modules", () => {
  const layout = moveBlock(addDivider(initial, "divider:x"), "divider:x", "a", "above");
  const next = resolveLayout([{ ids: ["a", "c", "d", "e", "new"] }], toggleDivider(layout, "divider:x"));
  assert.deepEqual(ids(next.tree), ["divider:x", "a", "c", "d", "e", "new"]);
  assert.deepEqual([...collapsedMembers(next)], ["a", "c", "d", "e", "new"]);
});

test("undo/redo stores immutable snapshots, ignores no-ops and invalidates redo", () => {
  const history = beginLayout(initial);
  assert.equal(recordLayout(history, resolveLayout(groups, initial)), history);
  const changed = recordLayout(history, addDivider(initial, "divider:x"));
  const undone = undoLayout(changed);
  assert.equal(undone.present, initial);
  assert.deepEqual(redoLayout(undone), changed);
  assert.deepEqual(recordLayout(undone, addDivider(initial, "divider:y")).future, []);
  assert.equal(undoLayout(history), history);
  assert.equal(redoLayout(history), history);
});

test("individual divider colors survive moves and undo/redo, and are removed with their divider", () => {
 const id = "divider:color";
 const added = addDivider(initial,id,"Netrunning");
 const colored = {...added,dividerColors:{...added.dividerColors,[id]:"#5dcbc9"}};
 const moved = moveBlock(colored,id,"a","above");
 assert.equal(resolveLayout(groups,moved).dividerColors[id],"#5dcbc9");
 const history = recordLayout(beginLayout(added),colored);
 assert.deepEqual(undoLayout(history).present.dividerColors,{});
 assert.deepEqual(redoLayout(undoLayout(history)).present.dividerColors,{[id]:"#5dcbc9"});
 assert.deepEqual(removeDivider(moved,id).dividerColors,{});
});

test("nested divider only owns the remainder of its column", () => {
  let layout = resolveLayout([{ids:["enemy","net","hack","goal"]}]);
  layout = moveBlock(layout, "hack", "net", "below");
  layout = moveBlock(layout, "goal", "hack", "below");
  layout = addDivider(layout, "divider:net");
  layout = moveBlock(layout, "divider:net", "hack", "above");
  assert.deepEqual(sectionMembers(layout).get("divider:net"), ["hack", "goal"]);
  assert.deepEqual([...collapsedMembers(toggleDivider(layout, "divider:net"))], ["hack","goal"]);
});
