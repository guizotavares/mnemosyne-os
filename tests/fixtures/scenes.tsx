// Real scene editor, intercepted local RPCs; never load public/config.js.
import Scenes from "../../src/Scenes";
import "../../src/v2.css";
import "../../src/sheet.css";
import "../../src/dice.css";
import "../../src/style.css";
import "../../src/styles/tokens.css";
import "../../src/styles/components.css";
import { useState } from "react";
import { createRoot } from "react-dom/client";
import type { Store } from "../../src/useSheets";
import { boundaryCompanion, companion, vehicle } from "./responsive-data";

const store = {
  scope: "scenes-ui-fixture",
  inProgress: new Map(),
  rows: (id: string) => params.has("responsive") && id === "fixture-owner" ? { "companion:fixture": params.has("boundary") ? boundaryCompanion : companion, ...vehicle } : params.has("layout") && id === "fixture-owner" ? {
    "companion:fixture": { name: "Kestrel", stat0: 6, stat1: 4, stat2: 3, stat3: 5, stat4: 2, maximum: 6, loss: 1, specialty: "Observação" },
  } : {},
  render() {},
} as unknown as Store;
const params = new URLSearchParams(location.search);
const live = params.has("live");
function Fixture() {
  const [page, navigate] = useState<"live" | "prepare" | "net">(live ? "live" : "prepare");
  return <main><div className="workspace">
    {params.has("layout") && <button data-testid="fixture-toggle-net" onClick={() => navigate(page === "net" ? "live" : "net")}>Alternar NET</button>}
    <Scenes director={!params.has("player")} people={params.has("layout") || params.has("responsive") ? [{ id: "fixture-owner", name: "Lince", version: 1 }] : []} sheets={store} active={live} own={null}
      destination={{ page }} openNet={() => navigate("net")} />
  </div></main>;
}
createRoot(document.getElementById("root")!).render(<Fixture />);

