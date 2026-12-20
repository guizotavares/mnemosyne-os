import "./pressure.css";

const marks: Record<number, string> = {
  6: "+1 Bala Letal para todos os jogadores",
  9: "+1 ponto para criação de inimigos",
  12: "+1 Bala Letal e +1 Adrenalina para todos os jogadores",
};
export function Pressure({ value, change, disabled = false }: {
  value: number | undefined;
  change?: (delta: number) => void;
  disabled?: boolean;
}) {
  const level = value ?? 0;
  const state = value === undefined ? "Sem sincronização" : level === 12 ? "Crítica" : level >= 9 ? "Severa" : level >= 6 ? "Elevada" : level ? "Crescente" : "Inativa";
  return <section className={change ? "pressure pressure-director" : "pressure pressure-compact"} aria-label="Pressão da mesa" data-level={level}>
    <header><span>PRESSÃO</span><strong>{value === undefined ? "—" : String(level).padStart(2, "0")} <small>/ 12</small></strong></header>
    <div className="pressure-scale" role="meter" aria-label="Pressão" aria-valuemin={0} aria-valuemax={12} aria-valuenow={value} aria-valuetext={state}>
      {Array.from({length:12}, (_,i) => i+1).map(n => <div key={n} className="pressure-step" data-filled={value !== undefined && n <= level} data-band={n >= 10 ? "critical" : n >= 6 ? "high" : "low"} data-mark={!!marks[n]} title={marks[n]}>
        <span className="pressure-cell"/>{marks[n] && <span className="pressure-mark"><b>{n}</b>{change && <span>{marks[n]}</span>}</span>}
      </div>)}
    </div>
    {change && <footer><span>{state}</span><button type="button" aria-label="Diminuir pressão" disabled={disabled || value === undefined || level === 0} onClick={() => change(-1)}>−</button><button type="button" aria-label="Aumentar pressão" disabled={disabled || value === undefined || level === 12} onClick={() => change(1)}>+</button></footer>}
  </section>;
}
