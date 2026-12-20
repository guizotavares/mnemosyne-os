/* In-memory sheet; no production config, authentication or network writes. */
import "../../src/v2.css";
import { Sheet } from "../../src/Sheet";
import "../../src/style.css";
import "../../src/styles/tokens.css";
import "../../src/styles/components.css";
import { createRoot } from "react-dom/client";
import { useState } from "react";
import type { Store, Value } from "../../src/useSheets";
import { boundaryCompanion, companion, vehicle } from "./responsive-data";

const initial: Record<string, Value> = {
  archetype: "Netrunner", profile: "Operadora", age: "Adulta",
  job: "Mercenária", motto: "Sempre existe uma próxima jogada.",
  flaw: "Não sabe quando parar.", breath: 7, adrenaline: 3, hero: 2,
  instability: 5, limit: 10, evolution: 1, ego: 2, bullets: 2,
  wounded: true, cash: 2400,
  "advantage:a": { name: "Sangue frio", color: "Turquesa", effect: "Mantém a calma sob pressão." },
  "advantage:b": { name: "Tudo ou nada", color: "Ouro", effect: "Uma última oportunidade." },
  "experience:a": { name: "Missão anterior", type: "Cicatriz", effect: "O passado não esquece." },
  "weapon:a": { name: "Pistola inteligente", cc: "+1", c: "+2", m: "0", l: "X", reserve: 3, unit: "Pentes", loaded: true, mods: "Mira inteligente" },
  "item:a": { name: "Kit de primeiros socorros", quantity: 2, effect: "Material médico." },
  "implant:a": { name: "Interface neural", category: "Cérebro", charge: 2, effect: "Conecta ao cyberdeck." },
  "contact:a": { name: "Contato de teste", bond: "Confiança", aid: "Informações" },
  "companion:a": { name: "Drone", maximum: 3, loss: 1 },
};
const params = new URLSearchParams(location.search);
if (params.has("responsive")) Object.assign(initial, vehicle, { "companion:a": companion });
if (params.has("boundary")) Object.assign(initial, { "companion:a": boundaryCompanion, "contact:a": { ...boundaryCompanion, name: "Contato de teste" } });
if (params.has("anatomy")) Object.assign(initial, {
  "implant:b": { name: "Coproc. sináptico", category: "Cérebro", charge: 1, variant: "Jailbreak" },
  "implant:c": { name: "Malha neural", category: "Sistema Nervoso", charge: 2, damaged: true },
  "implant:d": { name: "Bomba cardíaca", category: "Coração", charge: 1 },
  "implant:e": { name: "Ossatura reforçada", category: "Esqueleto", charge: 1 },
  "implant:f": { name: "Prótese de mão", category: "Mãos", charge: 0 },
});
const editable = !params.has("readonly");
function Fixture() {
  const [values, setValues] = useState(initial);
  const store = {
    online: true, scope: "sheet-fixture", rows: () => values,
    edits: new Map(), recent: new Map(),
    edit: (_id: string, key: string, value: Value) => setValues(previous => {
      const next = { ...previous, [key]: value };
      if (value === null) delete next[key];
      return next;
    }),
    flush: async () => {},
  } as unknown as Store;
  return <main><div className="workspace"><Sheet person={{id: "ace", name: "Lince", version: 1}} editable={editable} store={store} editor={null} canClose={() => true}/></div></main>;
}
createRoot(document.getElementById("root")!).render(<Fixture/>);
