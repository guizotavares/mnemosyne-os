import { useSyncExternalStore } from "react";
import { Accordion } from "./ui/Accordion";
import { Button } from "./ui/Button";
import { UiIcon } from "./ui/UiIcon";

type InstallEvent = Event & {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: "accepted" | "dismissed" }>;
};
let invitation: InstallEvent | null = null;
const listeners = new Set<() => void>();
function update(next: InstallEvent | null) {
  invitation = next;
  listeners.forEach((notify) => notify());
}
function subscribe(notify: () => void) {
  listeners.add(notify);
  return () => {
    listeners.delete(notify);
  };
}

// Browsers can offer installation before the account has been identified.
window.addEventListener("beforeinstallprompt", (event) => {
  event.preventDefault();
  update(event as InstallEvent);
});
window.addEventListener("appinstalled", () => update(null));

export function InstallApp() {
  const offer = useSyncExternalStore(subscribe, () => invitation);
  const ios = /iPhone|iPad|iPod/.test(navigator.userAgent) ||
    (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);
  if (
    matchMedia("(display-mode: standalone)").matches ||
    (navigator as Navigator & { standalone?: boolean }).standalone
  ) return null;
  if (!offer) {
    return ios
      ? (
        <Accordion icon="download" label="Instalar no dispositivo">
          <p>
            Abra a mesa no Safari. Em Compartilhar, escolha Adicionar à Tela de
            Início.
          </p>
        </Accordion>
      )
      : null;
  }
  return (
    <Button
      variant="row"
      onClick={async () => {
        update(null);
        try {
          await offer.prompt();
          await offer.userChoice;
        } catch { /* The browser may withdraw an expired prompt. */ }
      }}
    >
      <UiIcon name="download" />
      <span>Instalar Mnemosyne OS</span>
    </Button>
  );
}
