import "./confirmAction.css";

let active = false;
export function confirmAction(message: string): Promise<boolean> {
  if (active) return Promise.resolve(false);
  active = true;
  return new Promise(resolve => {
    const dialog = document.createElement("dialog");
    dialog.className = "mn-confirm";
    dialog.setAttribute("aria-labelledby", "mn-confirm-title");
    dialog.setAttribute("aria-describedby", "mn-confirm-message");
    const destructive = /remover|excluir|descartar|desconectar|cancelar|sem salvar/i.test(message);
    const heading = document.createElement("h2");
    heading.id = "mn-confirm-title";
    heading.textContent = destructive ? "Confirmar ação" : "Confirmação";
    const body = document.createElement("p");
    body.id = "mn-confirm-message";
    body.textContent = message;
    const actions = document.createElement("div");
    actions.className = "mn-confirm-actions";
    const cancel = document.createElement("button");
    cancel.type = "button";
    cancel.textContent = "Cancelar";
    const accept = document.createElement("button");
    accept.type = "button";
    accept.className = destructive ? "danger" : "accept";
    accept.textContent = "Confirmar";
    actions.append(cancel, accept);
    dialog.append(heading, body, actions);
    const previous = document.activeElement;
    dialog.addEventListener("close", () => {
      const result = dialog.returnValue === "yes";
      dialog.remove();
      active = false;
      if (previous instanceof HTMLElement && previous.isConnected) previous.focus({preventScroll:true});
      resolve(result);
    }, {once:true});
    cancel.onclick = () => dialog.close("no");
    accept.onclick = () => dialog.close("yes");
    dialog.addEventListener("cancel", e => { e.preventDefault(); dialog.close("no"); });
    document.body.append(dialog);
    try { dialog.showModal(); cancel.focus(); }
    catch { dialog.remove(); active = false; resolve(false); }
  });
}
