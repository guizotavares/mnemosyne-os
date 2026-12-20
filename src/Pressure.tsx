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

export function Pressure({ value, change, disabled = false }: {
  value?: number;
  change?: (delta: -1 | 1) => void;
  disabled?: boolean;
}) {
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
  const reading = <strong className="pressure-reading" aria-live="polite" aria-atomic="true">
    {value === undefined ? "—" : String(level).padStart(2, "0")}<span> / 12</span>
  </strong>;
  if (!change) return <div className="pressure pressure-compact" data-band={band(level)}>
    <Button variant="ghost" popoverTarget="pressure-info" aria-label="Ver marcos de Pressão">
      <span>Pressão</span>{reading}
    </Button>
    {scale}
    <div id="pressure-info" popover="auto">{reminders}</div>
  </div>;
  const locked = disabled || value === undefined;
  return <section className="pressure pressure-director" aria-label="Pressão da mesa" data-band={band(level)}>
    <div className="pressure-heading">
      <h2><UiIcon name="activity" />Pressão</h2>{reading}
    </div>
    <div className="pressure-body">
      {scale}
      {reminders}
      <div className="pressure-controls">
        <span>{state}</span>
        <Button aria-label="Diminuir pressão" disabled={locked || level === 0} onClick={() => change(-1)}>−</Button>
        <Button aria-label="Aumentar pressão" disabled={locked || level === 12} onClick={() => change(1)}>
          <UiIcon name="plus" />
        </Button>
      </div>
    </div>
  </section>;
}
