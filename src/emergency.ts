import { start, summary } from "../supabase/functions/mesa/engine.ts";
document.querySelector("button")!.onclick = () => {
  const input = document.querySelector("input")!;
  if (!input.reportValidity() || !input.value) return;
  const result = start(input.valueAsNumber, false);
  document.querySelector("output")!.textContent =
    result.dice.map((d) => d.face).join(" · ") + " — " + summary(result.dice);
};
