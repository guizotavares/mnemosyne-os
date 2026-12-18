// Real scene editor, intercepted local RPCs; never load public/config.js.
import Scenes from "../../src/Scenes";
import "../../src/v2.css";
import "../../src/sheet.css";
import "../../src/dice.css";
import "../../src/style.css";
import "../../src/styles/tokens.css";
import "../../src/styles/components.css";
import { createRoot } from "react-dom/client";
import type { Store } from "../../src/useSheets";

const store = {
  scope: "scenes-ui-fixture",
  inProgress: new Map(),
  rows: () => ({}),
  render() {},
} as unknown as Store;
const live = new URLSearchParams(location.search).has("live");
createRoot(document.getElementById("root")!).render(
  <main><div className="workspace">
    <Scenes director people={[]} sheets={store} active={live} own={null}
      destination={{ page: live ? "live" : "prepare" }} openNet={() => {}} />
  </div></main>
);
