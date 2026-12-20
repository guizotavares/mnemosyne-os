import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";

const root = new URL("../src/assets/anatomy/", import.meta.url);
const manifest = JSON.parse(readFileSync(new URL("manifest.json", root), "utf8"));

test("anatomical bundle preserves 24 external SVGs and a shared viewport", () => {
  const files = readdirSync(root, { recursive: true }).filter(p => String(p).endsWith(".svg"));
  assert.equal(files.length, 24);
  for (const file of files) {
    const body = readFileSync(join(root.pathname, String(file)), "utf8");
    assert.match(body, /<svg\b[^>]*width="560"[^>]*height="1000"[^>]*viewBox="0 0 560 1000"/);
    assert.doesNotMatch(body, /<(script|image|foreignObject)\b/i);
  }
  assert.equal(manifest.width, 560);
  assert.equal(manifest.height, 1000);
  assert.equal(manifest.viewBox, "0 0 560 1000");
  assert.equal(Object.keys(manifest.categories).length, 10);
  assert.equal(Object.keys(manifest.systems).length, 6);
  assert.equal(Object.keys(manifest.layers).length, 7);
});

test("manifest paths resolve and every category has in-frame anchors", () => {
  const paths = [manifest.default, ...Object.values(manifest.categories).map((x: any) => x.file),
    ...Object.values(manifest.systems).map((x: any) => x.file), ...Object.values(manifest.layers)];
  for (const path of paths) assert.ok(readFileSync(new URL(String(path), root)).length);
  for (const id of Object.keys(manifest.categories)) {
    const raw = manifest.anchors[id];
    const points = Array.isArray(raw[0]) ? raw : [raw];
    assert.ok(points.length);
    for (const [x, y] of points) assert.ok(x >= 0 && x <= manifest.width && y >= 0 && y <= manifest.height);
  }
});
