import { test } from "node:test";
import { readFileSync } from "node:fs";
import assert from "node:assert/strict";
test("Publicação compatível com a exigência de WHERE no Supabase", () => {
  const patch = readFileSync(
    new URL("../migrations/007_scene_publication.sql", import.meta.url),
    "utf8",
  ).replace(/\r\n/g, "\n");
  const setup = readFileSync(new URL("../setup.sql", import.meta.url), "utf8").replace(/\r\n/g, "\n");
  assert.ok(setup.includes(patch));
  for (const sql of [patch, setup]) {
    const publish = sql.slice(
      sql.lastIndexOf("create or replace function public.publish_scene"),
    ).split("end $$;")[0];
    const deletes = publish.match(/\bdelete\s+from\s+[^;]+;/gi) ?? [];
    assert.equal(deletes.length, 2);
    for (const stmt of deletes) {
      assert.match(
        stmt,
        /\bwhere\s+previous is distinct from p_id or not exists/i,
      );
    }
  }
});
