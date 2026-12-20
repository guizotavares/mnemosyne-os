import { useState } from "react";
import { createPortal } from "react-dom";
import { Models } from "./Models";
import { confirmAction } from "./confirmAction";
import { Button } from "./ui/Button";
import { UiIcon } from "./ui/UiIcon";
import { ModulePalette } from "./ui/ModulePalette";
import { Icon, Picker } from "./Icons";
import { RichTextEditor } from "./RichTextEditor";
import { RichTextView } from "./RichTextView";
import { Meter, AdrenalineBolt, Counter } from "./Resources";
import { ACTION_COST_MAX, normalizeActionCost, abilityTemplate, type AbilityOwner } from "./enemyAbilities";
import { enemyBreathPage, normalizeSpecialBreath, toggleSpecialBreath } from "./specialBreath";
import type { Module } from "./Scenes";

export const titles = {
  counter: "Contador",
  objective: "Objetivo",
  text: "Texto público",
  image: "Imagem",
  npc: "NPC aliado",
  companion: "Companheiro",
  net: "Netrunning",
  chase: "Perseguição",
  hack: "Quickhacking",
  enemy: "Inimigo",
};

export function Text(
  {
    title,
    value,
    set,
    long = false,
    rich = false,
    required = false,
    limit = 20000,
    readOnly,
  }: {
    readOnly?: boolean;
    title: string;
    value?: string;
    set: (s: string) => void;
    long?: boolean;
    rich?: boolean;
    required?: boolean;
    limit?: number;
  },
) {
  const props = {
    value: value ?? "",
    required,
    maxLength: limit,
    readOnly,
    "aria-label": title,
  };
  const Wrapper = rich ? "div" : "label";
  return (
    <Wrapper className="ui-field">
      {title}
      {rich ? <RichTextEditor label={title} value={value ?? ""} disabled={readOnly} onChange={set} onBlur={() => {}} /> : long
        ? (
          <textarea
            className="ui-input"
            {...props}
            rows={3}
            onChange={(e) => set(e.target.value)}
          />
        )
        : <input className="ui-input" {...props} onChange={(e) => set(e.target.value)} />}
    </Wrapper>
  );
}
export function NumberBox(
  { title, value, min = 0, max, set }: {
    title: string;
    value?: number;
    min?: number;
    max?: number;
    set: (n: number) => void;
  },
) {
  return (
    <label className="ui-field">
      {title}
      <input
        className="ui-input"
        aria-label={title}
        type="number"
        min={min}
        max={max}
        required
        inputMode="numeric"
        value={Number.isFinite(value) ? value : ""}
        onChange={(e) => set(e.target.valueAsNumber)}
        onFocus={(e) => e.target.select()}
      />
    </label>
  );
}

export function TrackEditor({ title, capacity, minimum, maximum, tint, trackColor, palette, positions, change }: {
  title: string; capacity: number; minimum: number; maximum?: number; tint?: string; trackColor?: string; palette?: import("react").ReactNode; positions?: number[];
  change: (size: number, positions: number[]) => void;
}) {
  const [requestedPage, setPage] = useState(1);
  const selected = normalizeSpecialBreath(positions, capacity);
  const { page, pages, start, end } = enemyBreathPage(capacity, requestedPage);
  const resize = (next: number) => {
    change(next, normalizeSpecialBreath(selected, next));
    setPage(enemyBreathPage(next, page).page);
  };
  return (
    <Meter title={title} tint={tint} trackColor={trackColor} max={capacity} value={selected.length}
      specialSegments={selected} toggleSpecial={n => change(capacity, toggleSpecialBreath(selected, capacity, n))}
      segmentRange={{ start, end }}
      headerEnd={<>{palette}<Counter title={title + " total"} value={capacity} max={maximum} min={minimum} change={resize} /></>}
      note="Clique nas caixas para torná-las especiais ou normais.">
      {pages > 1 && <div className="breath-page">
        <small>Caixas {start}–{end} de {capacity}</small>
        <Counter title="Página de caixas" value={page} min={1} max={pages} change={setPage} />
      </div>}
    </Meter>
  );
}
function abilityColor(color?: string, parent?: string): React.CSSProperties {
  const accent = [color, parent].find((value) => value && /^#[0-9a-f]{6}$/i.test(value));
  return { "--ability-accent": accent ?? "#ff8198" } as React.CSSProperties;
}
function ActionCost({ cost }: { cost: number }) {
  const count = normalizeActionCost(cost);
  return <span className="ability-cost" role="img" title={`Custo: ${count} de Adrenalina`} aria-label={`Custo: ${count} de Adrenalina`}>{count ? Array.from({ length: count }, (_, i) => <AdrenalineBolt key={i} />) : "0"}</span>;
}

export function AbilityEditor({ item: m, advantages = false, fragment: abilityFragment, patch }: {
  item: AbilityOwner; advantages?: boolean; fragment?: boolean; patch: (changes: AbilityOwner) => void;
}) {
  const [source, setSource] = useState<Module>();
  const abilities = (m.abilities ?? []).map(a => a.cost === undefined ? a : { ...a, cost: normalizeActionCost(a.cost) });
  const updateAbilities = (next: typeof abilities) => patch({ abilities: next });
  const [activeAbility, setActiveAbility] = useState<number | null>(null);
  const [abilityPicker, setAbilityPicker] = useState<"advantage" | "action">();
  return <>
    <div className="enemy-editor-abilities">
      {(advantages ? [false, true] : [true]).map(special => <div key={String(special)} className="enemy-editor-abilities">
        <div className="enemy-section-heading">
          <strong>{special ? "Ações especiais" : "Vantagens"}</strong>
          <div className="enemy-section-actions">
            <Button variant="ghost" onClick={() => {
              setActiveAbility(abilities.length);
              updateAbilities([...abilities, { name: "", effect: "", ...(special ? { cost: 1 } : {}) }]);
            }}><UiIcon name="plus" /> {special ? "Ação" : "Vantagem"}</Button>
            {!abilityFragment && <Button variant="ghost" aria-label={special ? "Adicionar ação especial do modelo" : "Adicionar vantagem do modelo"} onClick={() => setAbilityPicker(special ? "action" : "advantage")}>
              Do modelo
            </Button>}
          </div>
        </div>
        {abilities.map((a, i) => (a.cost !== undefined) === special && (
          <div key={i} className="ability ability-compact ability-accent" style={abilityColor(a.color, special ? "#ffc247" : m.color)}>
            <div className="ability-heading">
              <Picker value={a.icon} set={(icon) => updateAbilities(abilities.map((v, j) => i === j ? { ...v, icon: icon || undefined } : v))} />
              <Button variant="ghost" className="ability-toggle" aria-expanded={activeAbility === i}
                onClick={() => setActiveAbility(activeAbility === i ? null : i)}>
                <span>{a.name || (special ? "Nova ação" : "Nova vantagem")}</span>{special && <ActionCost cost={a.cost ?? 0} />}<UiIcon name="chevron" />
              </Button>
              <ModulePalette value={a.color ?? (special ? "#ffc247" : m.color)} defaultColor={special ? "#ffc247" : m.color ?? "#ff8198"} onChange={(color) => updateAbilities(abilities.map((v, j) => i === j ? { ...v, color } : v))} onReset={() => updateAbilities(abilities.map((v, j) => i === j ? { ...v, color: undefined } : v))} />
              <Button variant="ghost" className="ui-icon-button" aria-label="Duplicar capacidade" title="Duplicar capacidade"
                onClick={() => {
                  setActiveAbility(abilities.length);
                  updateAbilities([...abilities, { ...a }]);
                }}><UiIcon name="copy" /></Button>
              <Button variant="danger" className="ui-icon-button" aria-label="Remover capacidade" title="Remover capacidade"
                onClick={async () => {
                  if (await confirmAction("Remover capacidade?")) {
                    setActiveAbility(null);
                    updateAbilities(abilities.filter((_, j) => i !== j));
                  }
                }}><UiIcon name="trash" /></Button>
            </div>
            {activeAbility === i && <div className="ability-fields">
              <Text title="Nome da capacidade" limit={160} value={a.name}
                set={(name) => updateAbilities(abilities.map((v, j) => i === j ? { ...v, name } : v))} />
              {special && <NumberBox title="Custo de ativação · Adrenalina" min={0} max={ACTION_COST_MAX} value={a.cost} set={(cost) => updateAbilities(abilities.map((v, j) => i === j ? { ...v, cost: normalizeActionCost(cost) } : v))} />}
              <Text title="Efeito da capacidade" rich value={a.effect}
                set={(effect) => updateAbilities(abilities.map((v, j) => i === j ? { ...v, effect } : v))} />
              {!abilityFragment && <Button variant="ghost" onClick={() => setSource(abilityTemplate(a, m.color))}>
                <UiIcon name="backup" /> Salvar como modelo
              </Button>}
            </div>}
          </div>
        ))}
      </div>)}
      {m.ability && <div className="enemy-special-editor">
        <Button variant="ghost" onClick={() => {
          setActiveAbility(abilities.length);
          patch({ abilities: [...abilities, { name: "Ação especial", effect: m.ability ?? "", cost: 1 }], ability: "" });
        }}>Converter ação especial antiga</Button>
        <Text title="Ações especiais antigas" rich value={m.ability} set={(ability) => patch({ ability })} />
      </div>}
    </div>
    {abilityPicker && createPortal(
      <Models titles={titles} close={() => setAbilityPicker(undefined)} pickAbility={{
        special: abilityPicker === "action",
        insert: ability => {
          setActiveAbility(abilities.length);
          updateAbilities([...abilities, ability]);
        },
      }} />, document.body)}
    {source && createPortal(<Models titles={titles} source={source} close={() => setSource(undefined)} />, document.body)}
  </>;
}

export function AbilityList({ item: m, privateLabel }: { item: AbilityOwner; privateLabel?: boolean }) {
  if (!m.abilities?.length) return null;
  return <>
    {[false, true].map(special => m.abilities?.some(a => (a.cost !== undefined) === special) && (
      <div key={String(special)} className={"enemy-advantages" + (special ? " enemy-actions" : "")}>
        <h4>{special ? "Ações especiais" : "Vantagens"} {privateLabel && <small>· Privado</small>}</h4>
        {m.abilities?.map((a, i) => (a.cost !== undefined) === special && <div key={i} className="enemy-advantage ability-accent" style={abilityColor(a.color, special ? "#ffc247" : m.color)}>
          <span className="advantage-icon">{a.icon ? <Icon value={a.icon} /> : <UiIcon name="shield" />}</span>
          <div><strong>{a.name || (special ? "Ação especial" : "Vantagem")}</strong>{special && <ActionCost cost={a.cost ?? 0} />}<RichTextView value={a.effect ?? ""} /></div>
        </div>)}
      </div>
    ))}
  </>;
}
