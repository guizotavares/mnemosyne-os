import { AdrenalineBolt, meterTarget } from "./Resources";
import { Button } from "./ui/Button";
import { UiIcon } from "./ui/UiIcon";
import "./pressure.css";

const marks = [
  { at: 12, effect: "+1 Bala Letal e +1 Adrenalina", target: "Todos os jogadores", icon: "zap" },
  { at: 9, effect: "+1 ponto para criar inimigos", target: "Diretor", icon: "users" },
  { at: 6, effect: "+1 Bala Letal", target: "Todos os jogadores", icon: "activity" },
] as const;
const steps = Array.from({ length: 12 }, (_, i) => i + 1);
const band = (n: number) => n >= 9 ? "critical" : n >= 6 ? "high" : "low";

type ResourceProps = {
  value?: number;
  change: (target: number) => void;
  disabled?: boolean;
};

function Controls({ value, change, disabled, name, state }: ResourceProps & { name: string; state: string }) {
  const locked = disabled || value === undefined;
  return <div className="resource-controls">
    <span>{state}</span>
    <Button aria-label={`Diminuir ${name}`} disabled={locked || value === 0} onClick={() => value !== undefined && change(value - 1)}>−</Button>
    <Button aria-label={`Aumentar ${name}`} disabled={locked || value === 12} onClick={() => value !== undefined && change(value + 1)}>
      <UiIcon name="plus" />
    </Button>
  </div>;
}

function Reading({ value }: { value?: number }) {
  return <strong className="resource-reading" aria-live="polite" aria-atomic="true">
    {value === undefined ? "—" : String(value).padStart(2, "0")}<span> / 12</span>
  </strong>;
}

export function DirectorAdrenaline(props: ResourceProps) {
  const { value } = props;
  return <section className="hub-resource director-adrenaline" aria-label="Adrenalina do Diretor">
    <div className="resource-heading">
      <h2><UiIcon name="zap" />Adrenalina</h2><Reading value={value} />
    </div>
    <div className="adrenaline-track" role="group" aria-label="Ajustar adrenalina">
      {steps.map(n => (
        <button type="button" key={n} disabled={props.disabled || value === undefined}
          aria-label={`Adrenalina ${n}`} aria-pressed={n === value} data-filled={n <= (value ?? 0)}
          onClick={() => value !== undefined && props.change(meterTarget(n, value))}>
          <AdrenalineBolt />
        </button>
      ))}
    </div>
    <Controls {...props} name="adrenalina" state={value === undefined ? "Indisponível" : "Diretor"} />
  </section>;
}

export function Pressure({ value, change, disabled }: Partial<ResourceProps>) {
  const level = value ?? 0;
  const state = value === undefined ? "Indisponível" : level === 12 ? "Crítica" :
    level >= 9 ? "Severa" : level >= 6 ? "Elevada" : level ? "Crescente" : "Inativa";
  const scale = <div className="pressure-scale" role={value === undefined ? undefined : "meter"}
    aria-label="Pressão" aria-valuemin={0} aria-valuemax={12} aria-valuenow={value}
    aria-valuetext={value === undefined ? state : `${level} de 12 · ${state}`}>
    {steps.map(n => <span key={n} className="pressure-cell" data-filled={n <= level}
      data-band={band(n)}
      data-mark={marks.some(mark => mark.at === n)} />)}
  </div>;
  const reminders = <ul className="pressure-marks" aria-label="Marcos de Pressão">
    {marks.map(({ at, effect, target, icon }) => <li key={at} data-band={band(at)} data-reached={level >= at}>
      <b>{at}</b>
      <div><strong>{effect}</strong><span><UiIcon name={icon} />{target}</span></div>
    </li>)}
  </ul>;
  if (!change) return <div className="pressure pressure-compact" data-band={band(level)}>
    <Button variant="ghost" popoverTarget="pressure-info" aria-label="Ver marcos de Pressão">
      <span>Pressão</span><Reading value={value} />
    </Button>
    {scale}
    <div id="pressure-info" popover="auto">{reminders}</div>
  </div>;
  return <section className="hub-resource pressure pressure-director" aria-label="Pressão da mesa" data-band={band(level)}>
    <div className="resource-heading">
      <h2><UiIcon name="activity" />Pressão</h2><Reading value={value} />
    </div>
    <div className="pressure-body">
      {scale}
      {reminders}
      <Controls value={value} disabled={disabled} change={change} name="pressão" state={state} />
    </div>
  </section>;
}
