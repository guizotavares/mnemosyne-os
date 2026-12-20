import { useState } from "react";
import { attributes, skills } from "./rollCatalog";
import { difficulties, parseCommand } from "./testCommand";
import type { Member } from "./Team";
import { Button } from "./ui/Button";
import { Select } from "./ui/Select";
import { UiIcon } from "./ui/UiIcon";

export function TestComposer({ members, disabled, submit, dirty }: {
  members: Member[];
  disabled: boolean;
  submit: (data: Record<string, unknown>) => void;
  dirty: (value: boolean) => void;
}) {
  const [command, setCommand] = useState("");
  const [overrides, setOverrides] = useState<Partial<Record<"attr" | "skill" | "difficulty", string>>>({});
  const parsed = parseCommand(command);
  const { attr, skill, difficulty } = { ...parsed, ...overrides };
  const preview = [attr && attributes[+attr][0], skills.find(s => s.key === skill)?.name, difficulty].filter(Boolean);
  const [custom, expand] = useState(false);
  const [excluded, exclude] = useState<string[]>([]);
  const people = members.filter(p => !excluded.includes(p.id)).map(p => p.id);
  return <form className="test-composer" onChange={() => dirty(true)} onSubmit={e => {
    e.preventDefault();
    const data = new FormData(e.currentTarget);
    submit({
      name: parsed.name || "Teste coletivo",
      description: String(data.get("description")).trim() || null,
      difficulty, attr, skill, people,
    });
  }}>
    <div className="test-command">
      <input aria-label="Comando do teste" aria-describedby="command-preview" maxLength={160}
        placeholder="Ex. Físico + Força 2C" autoComplete="off" value={command}
        onChange={e => {
          const next = parseCommand(e.target.value);
          setCommand(e.target.value);
          setOverrides(old => Object.fromEntries(Object.entries(old).filter(([key]) => {
            const field = key as keyof typeof old;
            return parsed[field] === next[field];
          })));
        }} />
      <Button variant="primary" type="submit" disabled={disabled || !people.length}>
        <UiIcon name="arrow-right" />Pedir teste
      </Button>
    </div>
    <div id="command-preview" role="status">
      {preview.map(label => <span key={label}>{label}</span>)}
      {parsed.unmatched && !skill && <small>Combinação fora da ficha. Reserva manual.</small>}
    </div>
    <div className="test-settings">
      <Button variant="ghost" aria-expanded={custom} aria-controls="test-options" onClick={() => expand(!custom)}>
        <UiIcon name="users" />{people.length === members.length ? "Todos" : "Equipe"} ({people.length})
        · Opções <UiIcon name="chevron" />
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
        <label>Atributo<Select aria-label="Atributo" value={attr} onChange={e => setOverrides({...overrides, attr: e.target.value})}>
          <option value="">Livre</option>
          {attributes.map(([name], i) => <option value={i} key={name}>{name}</option>)}
        </Select></label>
        <label>Perícia<Select aria-label="Perícia" value={skill} onChange={e => setOverrides({...overrides, skill: e.target.value})}>
          <option value="">Livre</option>
          {skills.map(s => <option value={s.key} key={s.key}>{s.name}</option>)}
        </Select></label>
        <label>Dificuldade<Select aria-label="Dificuldade" value={difficulty}
          onChange={e => setOverrides({...overrides, difficulty: e.target.value})}>
          <option value="">Livre</option>
          {difficulties.map(d => <option key={d} value={d}>{d}</option>)}
        </Select></label>
      </div>
      <label>Descrição opcional<textarea name="description" rows={2} maxLength={3000} /></label>
    </div>
  </form>;
}
