import { createRoot } from "react-dom/client";
import { useState } from "react";
import { Workbench } from "../../src/Workbench";
import { Roller } from "../../src/Roller";
import { Session } from "../../src/Session";
import type { Store } from "../../src/useSheets";
import type { Member } from "../../src/Team";
import "../../src/v2.css";
import "../../src/style.css";
import "../../src/dice.css";
import "../../src/styles/tokens.css";
import "../../src/styles/components.css";

const director = !new URLSearchParams(location.search).has("player");
const people: Member[] = [
  { id: "player-a", name: "Mercenário com um nome bastante extenso", version: 1, status: "linked" },
  { id: "player-b", name: "Lince", version: 1, status: "linked" },
];
const portrait = document.createElement("canvas").toDataURL("image/jpeg");
const sheets = { scope: "hub-fixture", history: [], future: [], inProgress: new Map(), rows: (id: string) => id === "player-a" ? { portrait } : {}, render() {} } as unknown as Store;

function Fixture() {
  const [open, setOpen] = useState(true);
  return <main><div className="workspace">
    {director && <button type="button" onClick={() => setOpen(v => !v)}>Alternar área</button>}
    <div className={director ? undefined : "topline"} hidden={director && !open}>
      <Session director={director} own={director ? null : "player-a"} sheets={sheets} people={people} />
      {!director && <>
        <Workbench store={sheets} sync="" director={false} blocked={() => false} />
        <small className="save-status">✓ Salvo</small>
      </>}
    </div>
    <Roller director={director} own={director ? null : "player-a"} sheets={sheets} uid="fixture" people={people} />
  </div></main>;
}
createRoot(document.getElementById("root")!).render(<Fixture />);
