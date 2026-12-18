export const modulePalette = [
  ["Lavanda", "#b49aef"], ["Violeta", "#a78bfa"], ["Roxo", "#c084fc"], ["Magenta", "#e879c5"],
  ["Rosa", "#f472b6"], ["Carmesim", "#fb7185"], ["Coral", "#fb927f"], ["Laranja", "#fbac70"],
  ["Âmbar", "#e8bc65"], ["Lima", "#b7d875"], ["Verde", "#72d69c"], ["Esmeralda", "#5dd3ad"],
  ["Turquesa", "#5dd5d1"], ["Ciano", "#67cbea"], ["Azul", "#82a9f5"], ["Prata", "#adb5ca"],
] as const;

export function ModulePalette({ value, onChange }: { value?: string; onChange: (color: string) => void }) {
  const current = value?.toLowerCase() ?? "#55dbc9";
  return <fieldset className="module-color-picker">
    <legend>Cor do módulo</legend>
    <div className="module-swatches">
      {modulePalette.map(([name, color]) => (
        <button key={color} type="button" aria-label={name} title={name}
          aria-pressed={color === current} style={{ backgroundColor: color }}
          onClick={() => onChange(color)}>
          {color === current && <span aria-hidden="true">✓</span>}
        </button>
      ))}
      <label className="module-custom-color" title="Cor personalizada">
        <input type="color" aria-label="Cor personalizada" value={current} onChange={e => onChange(e.target.value)} />
      </label>
    </div>
  </fieldset>;
}
