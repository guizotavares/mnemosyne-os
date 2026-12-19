import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const source = readFileSync(new URL("../src/styles/tokens.css", import.meta.url), "utf8");
const tokens = new Map([...source.matchAll(/(--[\w-]+):\s*(#[\da-f]{6})\s*;/gi)].map(m => [m[1], m[2]]));
type RGB = number[];
function color(name: string): RGB {
  const value = tokens.get(name);
  assert.ok(value, `Token de cor ausente: ${name}`);
  return [1, 3, 5].map(i => parseInt(value.slice(i, i + 2), 16));
}
function luminance(rgb: RGB): number {
  const linear = rgb.map(c => {
    const v = c / 255;
    return v <= .04045 ? v / 12.92 : ((v + .055) / 1.055) ** 2.4;
  });
  return .2126 * linear[0]! + .7152 * linear[1]! + .0722 * linear[2]!;
}
function contrast(a: RGB, b: RGB): number {
  const l = luminance(a), r = luminance(b);
  return (Math.max(l, r) + .05) / (Math.min(l, r) + .05);
}
function minimum(a: RGB, b: RGB, limit: number, label: string) {
  const ratio = contrast(a, b);
  assert.ok(ratio >= limit, `${label}: ${ratio.toFixed(2)}:1 < ${limit}:1`);
}
const surfaces = ["--ui-bg", "--ui-surface", "--ui-surface-raised", "--ui-surface-input", "--ui-selected-bg"];
const feedback = ["--ui-success", "--ui-danger", "--ui-warning", "--ui-info"];
const mechanical = ["--red", "--yellow", "--positive", "--cyan", "--game-neural"];
const categories = ["enemy","hack","chase","npc","companion","counter","objective","text","image"].map(k => "--scene-" + k);

test("Paleta: texto, metadados, feedback e categorias têm contraste de leitura", () => {
  for (const surface of surfaces)
    for (const fg of ["--ui-text", "--ui-text-muted", "--ui-accent", ...feedback, ...mechanical, ...categories])
      minimum(color(fg), color(surface), 4.5, `${fg} sobre ${surface}`);
});
test("Paleta: botões primários, confirmação e estados mecânicos preenchidos", () => {
  for (const bg of ["--ui-accent", "--ui-accent-hover", "--ui-danger", "--ui-success"])
    minimum(color("--ui-accent-ink"), color(bg), 4.5, `Texto do botão ${bg}`);
  for (const bg of mechanical) {
    minimum(color("--ui-bg"), color(bg), 4.5, `Segmento preenchido ${bg}`);
    const hatched = color(bg).map(c => c * (1 - 0x14 / 255));
    minimum(color("--ui-bg"), hatched, 4.5, `Segmento preenchido e riscado ${bg}`);
  }
  minimum(color("--ui-danger"), color("--ui-danger-hover-bg"), 4.5, "Hover de ação destrutiva");
});
test("Paleta: bordas de controle e foco permanecem perceptíveis", () => {
  for (const bg of surfaces)
    for (const fg of ["--ui-border-control", "--ui-focus", "--ui-accent", "--ui-info"])
      minimum(color(fg), color(bg), 3, `${fg} sobre ${bg}`);
});
test("Paleta: texto de cor livre mantém contraste até no pior caso (#000000)", () => {
  // Mistura sRGB adotada pelas regras de acento: 40% da cor livre, 60% do texto.
  // Preto minimiza a luminância para qualquer cor RGB personalizada.
  const darkest = color("--ui-text").map(c => c * .60);
  for (const bg of surfaces)
    minimum(darkest, color(bg), 4.5, `Cor livre sobre ${bg}`);
  const tint = Number(source.match(/--ui-module-tint:\s*(\d+)%/)?.[1]) / 100;
  assert.ok(tint > 0 && tint < 1);
  // Test the same chosen color in the foreground and tinted card.
  for (let r = 0; r <= 255; r += 15)
    for (let g = 0; g <= 255; g += 15)
      for (let b = 0; b <= 255; b += 15) {
        const accent = [r, g, b];
        const ink = color("--ui-text").map((c, i) => c * .60 + accent[i]! * .40);
        const bg = color("--ui-surface-raised").map((c, i) => c * (1 - tint) + accent[i]! * tint);
        minimum(ink, bg, 4.5, "Cor livre sobre cartão tingido");
      }
});
test("NET: estado da aba ativa não depende de variável restrita ao mapa", () => {
  const css = readFileSync(new URL("../src/network.css", import.meta.url), "utf8");
  const selected = css.match(/\.net-workspace-tabs > button\[aria-pressed=true\]\s*\{([^}]+)\}/)?.[1];
  assert.ok(selected);
  assert.match(selected, /border-color:\s*var\(--ui-info\)/);
  assert.match(selected, /box-shadow:[^;]+var\(--ui-info\)/);
});

test("Paleta: destaques padrão usam as cores aprovadas da Paleta Mnemosyne", () => {
  const palette = readFileSync(new URL("../src/ui/ModulePalette.tsx", import.meta.url), "utf8").split("] as const;")[0];
  const approved = new Set(palette.match(/#[0-9a-f]{6}/gi));
  for (const key of ["--ui-accent", ...feedback, ...mechanical, ...categories])
    assert.ok(approved.has(tokens.get(key)!), `${key} fora da paleta aprovada`);
});
