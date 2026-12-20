import { test } from "node:test";
import assert from "node:assert/strict";
import { parseCommand } from "../src/testCommand.ts";

test("Interpreta atributos, perícias e atalhos sem exigir acentuação", () => {
  assert.deepEqual(parseCommand(" FISICO + forca 2c "), {
    attr: "0", skill: "stat03", difficulty: "2 Críticos", name: "", unmatched: false,
  });
  assert.equal(parseCommand("manha  de rua 2B").skill, "stat44");
  assert.equal(parseCommand("Presença+Pontaria 1E").attr, "2");
  assert.equal(parseCommand("Percepção").skill, "stat41");
  assert.equal(parseCommand("Dificuldade: 2C").difficulty, "2 Críticos");
  assert.equal(parseCommand("Dificuldade: 2C").name, "");
  assert.equal(parseCommand("Reação 2 Críticos").name, "Reação");
});
test("Texto livre e combinações desconhecidas não inventam perícias", () => {
  assert.deepEqual(parseCommand("Força + Atletismo 2C"), {
    name: "Força + Atletismo", attr: "", skill: "", difficulty: "2 Críticos", unmatched: true,
  });
  assert.equal(parseCommand("Setor 12C").name, "Setor 12C");
  assert.equal(parseCommand("").difficulty, "");
});

test("Reconhece abreviações únicas e erros de digitação sem inventar combinações", () => {
  for (const input of ["PER", "Percepcao", "Percepçao", "Percepsao", "Percpecao"])
    assert.equal(parseCommand(input + " 2C").skill, "stat41");
  assert.equal(parseCommand("INS + PER 2c").attr, "4");
  assert.equal(parseCommand("INS + PER 2c").difficulty, "2 Críticos");
  assert.equal(parseCommand("FOR").skill, "stat03");
  assert.equal(parseCommand("LUT").skill, "stat02");
  assert.equal(parseCommand("Reação").name, "Reação");
  assert.equal(parseCommand("PE").skill, "");
});
