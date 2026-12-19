// Standalone visual fixture: real Workbench and styles, no Supabase config.
import { Workbench } from "../../src/Workbench";
import "../../src/v2.css";
import "../../src/sheet.css";
import "../../src/dice.css";
import "../../src/style.css";
import "../../src/styles/tokens.css";
import "../../src/styles/components.css";
import { createRoot } from "react-dom/client";
import { useState } from "react";
import type { Store } from "../../src/useSheets";

function Fixture() {
  const [revision, setRevision] = useState(1);
  const store = {
    scope: "settings-ui-fixture",
    history: revision ? [1] : [],
    future: revision ? [] : [1],
    move(redo: boolean) {
      if (redo === !!revision) return "Sem alterações.";
      setRevision(redo ? 1 : 0);
      return redo ? "Alteração refeita." : "Alteração desfeita.";
    },
    online: true,
    failed: false,
    inProgress: new Map(),
    edits: new Map(),
    corrupt: new Map(),
    render() {},
  } as unknown as Store;

  return <main><div className="workspace">
    <div className="topline">
      <Workbench director store={store} sync="" blocked={() => false} onLeave={async () => {
        document.body.dataset.left = "true";
      }} />
    </div>
    <button id="legacy">Controle antigo</button>
  </div></main>;
}
createRoot(document.getElementById("root")!).render(<Fixture />);
