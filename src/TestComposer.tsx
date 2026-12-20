import { useState } from "react";
import { NAMES } from "../supabase/functions/mesa/engine.ts";
import { skills } from "./RollTools";
import { attributes } from "./stats";
import type { Member } from "./Team";
import { Button } from "./ui/Button";
import { Select } from "./ui/Select";
import { UiIcon } from "./ui/UiIcon";

const difficulties = Object.entries(NAMES).flatMap(([level, names]) =>
  Array.from({ length: Math.floor(9 / +level) }, (_, i) => (i + 1) + " " + names[i ? 1 : 0])
);

export function TestComposer({ members, disabled, submit, dirty }: {
  members: Member[];
  disabled: boolean;
  submit: (data: Record<string, unknown>) => void;
  dirty: (value: boolean) => void;
}) {
  const [custom, expand] = useState(false);
  const [excluded, exclude] = useState<string[]>([]);
  const people = members.filter(p => !excluded.includes(p.id)).map(p => p.id);
  return <form className="test-composer" onChange={() => dirty(true)} onSubmit={e => {
    e.preventDefault();
    const data = new FormData(e.currentTarget);
    submit({
      name: String(data.get("name")).trim() || "Teste coletivo",
      description: String(data.get("description")).trim() || null,
      difficulty: data.get("difficulty"), attr: data.get("attr"), skill: data.get("skill"), people,
    });
  }}>
    <div className="test-command">
      <label>Teste<input name="name" maxLength={160} placeholder="Ex. Reação" /></label>
      <label>Dificuldade<Select name="difficulty" aria-label="Dificuldade">
        <option value="">Livre</option>
        {difficulties.map(d => <option key={d} value={d}>{d}</option>)}
      </Select></label>
      <Button variant="primary" type="submit" disabled={disabled || !people.length}>
        <UiIcon name="arrow-right" />Pedir teste
      </Button>
    </div>
    <div className="test-settings">
      <Button variant="ghost" aria-expanded={custom} aria-controls="test-options" onClick={() => expand(!custom)}>
        <UiIcon name="users" />{people.length === members.length ? "Todos" : "Equipe"} ({people.length})
        <UiIcon name="chevron" />
      </Button>
      <small>{members.length ? "30 s para rolar · 15 s para ajustar" : "Nenhum jogador vinculado."}</small>
    </div>
    <div hidden={!custom} id="test-options">
      <fieldset>
        <legend>Quem vai rolar?</legend>
        {members.map(p => <label key={p.id}>
          <input type="checkbox" checked={people.includes(p.id)}
            onChange={e => exclude(e.target.checked ? excluded.filter(id => id !== p.id) : [...excluded, p.id])} />
          {p.name}
        </label>)}
      </fieldset>
      <div className="test-suggestions">
        <label>Atributo<Select name="attr" aria-label="Atributo">
          <option value="">Livre</option>
          {attributes.map(([name], i) => <option value={i} key={name}>{name}</option>)}
        </Select></label>
        <label>Perícia<Select name="skill" aria-label="Perícia">
          <option value="">Livre</option>
          {skills.map(s => <option value={s.key} key={s.key}>{s.name}</option>)}
        </Select></label>
      </div>
      <label>Descrição opcional<textarea name="description" rows={2} maxLength={3000} /></label>
    </div>
  </form>;
}
