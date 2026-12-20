import { useEffect, useState, type CSSProperties } from "react";
import manifest from "./assets/anatomy/manifest.json";
import { UiIcon } from "./ui/UiIcon";
import type { Card } from "./useSheets";
import "./anatomicalHUD.css";

const images = import.meta.glob<string>(
  ["./assets/anatomy/categorias/*.svg", "./assets/anatomy/sistemas/muscular.svg"],
  { eager: true, query: "?url", import: "default" },
);
const source = (file: string) => images["./assets/anatomy/" + file];
type Slug = keyof typeof manifest.categories;
type Point = [number, number];
// Connector endpoints sit in two separate lanes, outside the body.
// Anchor coordinates themselves come directly from the supplied manifest.
const codes: Record<Slug, string> = { cerebro: "CÉR", olhos: "OLH", "sistema-nervoso": "NEU", coracao: "COR", bracos: "BRA", corpo: "TRON", maos: "MÃOS", pele: "PELE", pernas: "PER", esqueleto: "OSS" };
const lanes: Record<Slug, Point> = {
  cerebro: [52, 80], olhos: [508, 100],
  "sistema-nervoso": [52, 400], coracao: [508, 350],
  bracos: [52, 240], corpo: [508, 480],
  maos: [52, 560], pele: [508, 220],
  pernas: [52, 720], esqueleto: [508, 620],
};
const regions = (Object.keys(manifest.categories) as Slug[]).map(id => {
  const anchor = manifest.anchors[id];
  const anchors = (Array.isArray(anchor[0]) ? anchor : [anchor]) as Point[];
  return { id, ...manifest.categories[id], anchors, endpoint: lanes[id] };
});
export const anatomyCategories = regions.map(r => r.label);
const modes = [{ id: "", file: manifest.default }, ...regions];
export type ImplantRecord = { key: string; data: Card };

function AnatomyLayers({ mode }: { mode: string }) {
  const [ready, setReady] = useState<Set<string>>(() => new Set());
  const [shown, setShown] = useState("");
  useEffect(() => { if (ready.has(mode)) setShown(mode); }, [mode, ready]);
  function markReady(id: string) {
    setReady(previous => previous.has(id) ? previous : new Set([...previous, id]));
  }
  return <div className="anatomy-layers" aria-hidden="true" data-mode={shown || "geral"}>
    {modes.map(({ id, file }) => <img key={id || "overview"}
      src={source(file)} alt="" width={manifest.width} height={manifest.height}
      className={shown === id ? "visible" : ""}
      decoding="async" fetchPriority={id === mode ? "high" : "low"}
      onLoad={() => markReady(id)} />)}
  </div>;
}

type HUDProps = {
  implants?: ImplantRecord[];
  category: string;
  filter: (name: string) => void;
  selectedImplant?: string;
  openImplant?: (key: string) => void;
};

export function AnatomicalHUD({ implants, category, filter, selectedImplant, openImplant }: HUDProps) {
  const tracked = implants !== undefined;
  const installed = implants ?? [];
  const selected = regions.find(r => r.label === category);
  const selectedRecords = selected ? installed.filter(r => r.data.category === selected.label) : [];
  const groups = regions.map(region => ({
    ...region, records: installed.filter(r => r.data.category === region.label),
  }));
  const activeGroups = groups.filter(r => r.records.length || selected?.id === r.id);
  const toggle = (name: string) => filter(category === name ? "" : name);
  const load = installed.reduce((total, {data}) => total + Number(data.charge ?? 0), 0);
  const status = load > 4 ? "overload" : "";
  return <div className="anatomy-hud">
    {tracked ? <div className="neural-telemetry">
      <div><b>Carga neural</b><output className={status}>{load}<span> / 4</span></output></div>
      <div className="loadbar" aria-hidden="true">
        {Array.from({ length: Math.max(4, load) }, (_, i) => <i key={i} className={i < load ? i < 4 ? "safe" : "excess" : ""} />)}
      </div>
      <small className={status}>Carga segura 4 · {load > 4 ? "Excesso +" + (load - 4) : "Sem excesso"}</small>
    </div> : <p className="anatomy-note">Consulta anatômica · Esta ficha não registra implantes por região.</p>}
    <div className="neural-map">
      <div className="anatomy-instrument">
        <div className="anatomy-mode"><span>Diagnóstico</span><strong aria-live="polite">{selected?.label ?? "Visão geral"}</strong></div>
        <div className="neural-scan" data-category={selected?.id ?? "geral"}>
          <AnatomyLayers mode={selected?.id ?? ""} />
          <svg className="anatomy-connectors" viewBox={manifest.viewBox} aria-hidden="true">
            {activeGroups.map(r => {
              const [ex, ey] = r.endpoint;
              const active = selected?.id === r.id;
              // A bilateral region may have two dots, but only one grouped control.
              return <g key={r.id} className={active ? "selected" : ""} data-region={r.id} data-present={r.records.length > 0}>
                {r.anchors.map(([x, y], i) => <g key={i}>
                  <path d={`M${x} ${y} L${ex < manifest.centerX ? 98 : 462} ${ey} H${ex}`} />
                  <circle cx={x} cy={y} r="9" />
                  <circle cx={x} cy={y} r="3.5" />
                </g>)}
              </g>;
            })}
          </svg>
          {activeGroups.map(r => <button className="anatomy-marker" key={r.id} type="button"
            aria-label={`Localizar ${r.label}${tracked ? " · " + r.records.length + " implantes" : ""}`}
            title={r.label} aria-pressed={selected?.id === r.id}
            data-present={r.records.length > 0}
            style={{ "--marker-x": `${r.endpoint[0] / manifest.width * 100}%`, top: `${r.endpoint[1] / manifest.height * 100}%` } as CSSProperties}
            onClick={() => toggle(r.label)}>
            <span>{tracked ? r.records.length : <UiIcon name="activity" />}</span><small aria-hidden="true">{codes[r.id]}</small>
          </button>)}
        </div>
        <div className="anatomy-legend"><span><i />{tracked ? "Implantes" : "Região selecionada"}</span>{tracked && <span><i className="empty" />Sem implante</span>}</div>
      </div>
      <div className="neural-regions" role="group" aria-label="Regiões corporais">
        <button className="anatomy-overview" type="button" aria-label="Visão geral" aria-pressed={!selected} onClick={() => filter("")}>
          <span>Visão geral</span>{tracked && <b>{installed.length}</b>}
        </button>
        {groups.map(r => <button key={r.id} type="button" aria-label={"Filtrar " + r.label}
          aria-pressed={selected?.id === r.id} onClick={() => toggle(r.label)}
          className={r.records.length ? "installed" : ""}>
          <span><i style={{ "--system-color": r.accent } as CSSProperties} />{r.label}</span>
          {tracked && <b>{r.records.length}</b>}
        </button>)}
      </div>
    </div>
    {tracked && selected && <div className="anatomy-details">
      <h4>{selected.label} <small>{selectedRecords.length} {selectedRecords.length === 1 ? "implante" : "implantes"}</small></h4>
      {!selectedRecords.length ? <p>Nenhum implante registrado nesta região.</p> : selectedRecords.map(({key, data}) =>
        <button className="anatomy-implant" key={key} type="button" aria-label={"Abrir implante " + String(data.name || "Implante")}
          aria-current={selectedImplant === key ? "true" : undefined} onClick={() => openImplant?.(key)}>
          <span><strong>{String(data.name || "Implante")}</strong>
          {(data.damaged || data.variant === "Jailbreak") && <small className={data.damaged ? "damaged" : ""}>{[data.damaged && "Avaria", data.variant === "Jailbreak" && "Jailbreak"].filter(Boolean).join(" · ")}</small>}</span>
          <b>Carga {Number(data.charge ?? 0)}</b><UiIcon name="chevron" />
        </button>)}
    </div>}
  </div>;
}

export function Neural(props: HUDProps) {
  const count = props.implants?.length ?? 0;
  return <section className="sheetbox neural">
    <h3>Cyberware <small>{count} {count === 1 ? "implante" : "implantes"}</small></h3>
    <AnatomicalHUD {...props} />
  </section>;
}

export function NPCAnatomy() {
  const [open, setOpen] = useState(false);
  const [category, filter] = useState("");
  return <details className="npc-anatomy" onToggle={e => setOpen(e.currentTarget.open)}>
    <summary>Diagnóstico anatômico</summary>
    {open && <AnatomicalHUD category={category} filter={filter} />}
  </details>;
}
