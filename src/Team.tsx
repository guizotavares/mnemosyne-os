import { Portrait } from "./Icons";
import { useEffect, useState } from "react";
import { type Character, command, db } from "./api";
import { activeConditions, Meter } from "./Resources";
import { Field } from "./Sheet";
import { ModulePalette } from "./ui/ModulePalette";
import type { Card, Store } from "./useSheets";
import "./team.css";
export type Member = Character & {
  status?: "archived" | "linked" | "invited" | "open";
};
const message = (e: unknown) =>
  e instanceof Error ? e.message : "A operação falhou.";
export function InviteControls(
  { person, refresh, visible = true }: {
    person: Member;
    refresh: () => Promise<void>;
    visible?: boolean;
  },
) {
  const [link, setLink] = useState(""),
    [notice, setNotice] = useState(""),
    [cleared, setCleared] = useState(false),
    [busy, setBusy] = useState(false),
    [confirm, setConfirm] = useState("");
  // A successful issue can arrive before Realtime or the next roster snapshot.
  const status = link ? "invited" : cleared ? "open" : person.status;
  useEffect(() => {
    if (!visible) setConfirm("");
  }, [visible]);
  useEffect(() => {
    if (!(person.status === "invited" && link)) setConfirm("");
    setCleared(false);
    if (person.status !== "invited") {
      setLink("");
      setNotice((notice) =>
        notice === "Link copiado." ||
          notice === "Selecione e copie o link acima."
          ? ""
          : notice
      );
    }
  }, [person.status]);
  async function act(action: string) {
    if (busy) return;
    setBusy(true);
    setNotice("");
    setConfirm("");
    try {
      const result = await command(action, { character: person.id });
      setCleared(!result.token);
      if (result.token) {
        setLink(
          location.origin + location.pathname + "#convite/" + result.token,
        );
      } else {
        setLink("");
        setNotice(
          action === "cancel" ? "Convite cancelado." : "Acesso revogado.",
        );
      }
      await refresh();
    } catch (e) {
      setNotice(message(e));
      void refresh();
    } finally {
      setBusy(false);
    }
  }
  // Keep the issued link in this mounted director card only. Never persist tokens.
  if (!visible) return null;
  return (
    <section className="invite-actions">
      <h3>Acesso do jogador</h3>
      {status === "invited" && !link && (
        <p>Há um convite pendente. Gerar outro invalida o anterior.</p>
      )}
      <div className="row">
        {status !== "linked" && (
          <button
            type="button"
            disabled={busy}
            onClick={() =>
              status === "invited" ? setConfirm("issue") : act("issue")}
          >
            Gerar convite
          </button>
        )}
        {(status === "linked" || status === "invited") && (
          <details>
            <summary>Gerenciar acesso</summary>
            <div className="row">
              {status === "linked"
                ? (
                  <>
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => setConfirm("replace")}
                    >
                      Trocar dispositivo
                    </button>
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => setConfirm("disconnect")}
                    >
                      Revogar vínculo
                    </button>
                  </>
                )
                : (
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => act("cancel")}
                  >
                    Cancelar convite
                  </button>
                )}
            </div>
          </details>
        )}
      </div>
      {confirm && (
        <div className="feedback">
          <p>
            {confirm === "issue"
              ? "Invalidar o convite anterior e gerar outro?"
              : confirm === "replace"
              ? "Encerrar o acesso anterior e gerar um novo link?"
              : "Encerrar o acesso deste jogador e cancelar convites pendentes?"}
          </p>
          <button type="button" disabled={busy} onClick={() => act(confirm)}>
            Confirmar
          </button>{" "}
          <button type="button" onClick={() => setConfirm("")}>Voltar</button>
        </div>
      )}
      {link && (
        <div className="feedback">
          <label>
            Convite individual · válido por 24 h
            <input readOnly value={link} onFocus={(e) => e.target.select()} />
          </label>
          <button
            type="button"
            disabled={busy}
            onClick={async () => {
              try {
                await navigator.clipboard.writeText(link);
                setNotice("Link copiado.");
              } catch {
                setNotice("Selecione e copie o link acima.");
              }
            }}
          >
            Copiar link
          </button>
        </div>
      )}
      {notice && <p role="status">{notice}</p>}
    </section>
  );
}
const tracks = [
  ["breath", "Fôlego perdido", 12, 0, "red"],
  ["instability", "Instabilidade", 12, 0, ""],
  ["adrenaline", "Adrenalina", 6, 1, "yellow"],
  ["hero", "Protagonismo", 3, 1, ""],
  ["evolution", "Evoluções", 3, 0, "mint"],
  ["bullets", "Balas Letais", 6, 1, "red"],
] as const;
const accessNames = {
  linked: "Vinculado",
  invited: "Convite pendente",
  open: "Sem vínculo",
  archived: "Arquivado",
};
function initials(name: string) {
  const parts = name.trim().split(/\s+/);
  if (!parts[0]) return "—";
  return (Array.from(parts[0])[0] +
    (parts.length > 1 ? Array.from(parts.at(-1)!)[0] : "")).toUpperCase();
}
type TeamProps = {
  people: Member[];
  director: boolean;
  own: string | null;
  sheets: Store;
  open: (id: string) => void;
  refresh: () => Promise<void>;
  empty: boolean;
};
export function Team(
  { people, director, own, sheets, open, refresh, empty }: TeamProps,
) {
  const [tool, setTool] = useState(""),
    [pending, setPending] = useState(false),
    [error, fail] = useState<{ id: string; message: string } | null>(null);
  const active = people.filter((c) => c.status !== "archived").sort((a, b) =>
    Number(b.id === own) - Number(a.id === own)
  );
  const archived = people.filter((c) => c.status === "archived");
  function toggle(key: string) {
    setTool((t) => t === key ? "" : key);
    fail(null);
  }
  async function archive(c: Member, hide: boolean) {
    if (pending) return;
    if ([...sheets.edits.values()].some((d) => d.row.character_id === c.id)) {
      fail({
        id: c.id,
        message: "Conclua as alterações da ficha antes de arquivar.",
      });
      return;
    }
    setPending(true);
    fail(null);
    try {
      const { error } = await db!.rpc("archive_character", {
        p_id: c.id,
        p_version: c.version,
        p_archive: hide,
      });
      if (error) {
        fail({
          id: c.id,
          message: error.code === "40001"
            ? "O personagem mudou. Confira a equipe atualizada antes de tentar de novo."
            : "Não foi possível atualizar o personagem. Confira a conexão e tente de novo.",
        });
      } else setTool("");
      await refresh();
      if (!hide) await sheets.refresh();
    } catch {
      fail({
        id: c.id,
        message:
          "Não foi possível confirmar a atualização do personagem. Confira a equipe.",
      });
    } finally {
      setPending(false);
    }
  }
  return (
    <>
      {!active.length && empty && (
        <p className="muted">
          {director
            ? "Crie um personagem para convidar um jogador."
            : "Ainda não há personagens ativos."}
        </p>
      )}
      <div className="teamgrid">
        {active.map((c) => {
          const f = sheets.rows(c.id),
            weapons = Object.entries(f).filter(([k]) =>
              k.startsWith("weapon:")
            ) as [string, Card][];
          const defaultAccent = [
            "#b39aff",
            "#72d8c4",
            "#f9b781",
            "#86bbff",
            "#f19eba",
          ][parseInt(c.id.slice(0, 4), 16) % 5];
          const accent = typeof f.identityColor === "string" && /^#[0-9a-f]{6}$/i.test(f.identityColor) ? f.identityColor : defaultAccent;
          const canColor = sheets.online && (director || c.id === own);
          const edit = tool === c.id + "edit",
            manage = tool === c.id + "manage";
          const limit = Number(f.limit ?? 12);
          return (
            <article
              key={c.id}
              className="teammate"
              style={{ "--identity": accent } as React.CSSProperties}
            >
              <div className="teamhead-wrap">
              <button
                type="button"
                className="teamhead"
                onClick={() => open(c.id)}
                aria-label={"Abrir ficha de " + c.name}
              >
                <Portrait value={f.portrait} fallback={initials(c.name)} />
                <span>
                  <strong>{c.name}</strong>
                  <small>
                    {[
                      c.id === own ? "Sua ficha" : "",
                      f.archetype || f.job,
                      director && c.status ? accessNames[c.status] : "",
                    ].filter(Boolean).join(" · ")}
                  </small>
                </span>
                <svg
                  className="openarrow"
                  width="21"
                  height="21"
                  viewBox="0 0 24 24"
                  aria-hidden="true"
                >
                  <path
                    d="m9 5 7 7-7 7"
                    stroke="currentColor"
                    strokeWidth="2"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                    fill="none"
                  />
                </svg>
              </button>
              {canColor && <ModulePalette value={accent} defaultColor={defaultAccent}
                onChange={(color) => sheets.edit(c.id, "identityColor", color)}
                onReset={() => sheets.edit(c.id, "identityColor", "")} />}
              </div>
              {sheets.online && (
                <div className={edit ? "readings" : "readings summary-grid"}>
                  {tracks.map(([field, name, max, base, tint]) => {
                    const v = Number(f[field] ?? base);
                    const cap = field === "instability"
                      ? limit
                      : Number(f[field + "Max"] ?? max);
                    return edit && director
                      ? (
                        <Meter
                          key={field}
                          title={name}
                          value={v}
                          max={field === "instability" ? max : cap}
                          unbounded={field === "instability" ||
                            field === "hero"}
                          limit={cap}
                          tint={tint + " " + field}
                          change={(v) => sheets.edit(c.id, field, v)}
                        />
                      )
                      : (
                        <div className={"reading " + tint} key={field}>
                          <span>{name}</span>
                          <b>
                            {v}
                            <span>/{cap}</span>
                          </b>
                        </div>
                      );
                  })}
                  {edit && director
                    ? (
                      <Field
                        kind="num"
                        label="EGO · doses"
                        value={Number(f.ego ?? 1)}
                        disabled={false}
                        set={(v, d) => sheets.edit(c.id, "ego", v, d)}
                        flush={() =>
                          void sheets.flush(c.id + "/ego")}
                      />
                    )
                    : (
                      <div className="ego-count">
                        EGO{" "}
                        <b>
                          {Number(f.ego ?? 1)}{" "}
                          {Number(f.ego ?? 1) === 1 ? "dose" : "doses"}
                        </b>
                      </div>
                    )}
                  <div className="condition-row">
                    {activeConditions(f).map(([k, t, e]) => (
                      <div className="team-condition" key={k}>
                        <b>{t}</b> {e}
                      </div>
                    ))}
                    {!activeConditions(f).length && (
                      <small>Sem condições</small>
                    )}
                  </div>
                  {weapons.map(([key, w]) => {
                    const set = (
                      field: string,
                      v: string | number | boolean,
                      delay?: number,
                    ) =>
                      sheets.edit(c.id, key, {
                        ...sheets.rows(c.id)[key] as Card,
                        [field]: v,
                      }, delay);
                    return (
                      <div className="ammo" key={key}>
                        <strong>{w.name || "Arma"}</strong>
                        {edit && director
                          ? (
                            <div className="editammo">
                              <Field
                                label={String(w.unit ?? "Pentes") +
                                  " em reserva"}
                                kind="num"
                                value={w.reserve ?? 0}
                                disabled={false}
                                set={(v, d) => set("reserve", v, d)}
                                flush={() =>
                                  void sheets.flush(c.id + "/" + key)}
                              />
                              <label>
                                <input
                                  type="checkbox"
                                  checked={!!w.loaded}
                                  onChange={(e) =>
                                    set("loaded", e.target.checked)}
                                />{" "}
                                Carregada
                              </label>
                            </div>
                          )
                          : (
                            <span>
                              {w.loaded ? "Carregada · " : ""}
                              {w.reserve ?? 0} {w.unit || "Pentes"}
                            </span>
                          )}
                      </div>
                    );
                  })}
                </div>
              )}
              {director && (
                <>
                  <div className="teamtools">
                    <button
                      type="button"
                      aria-expanded={edit}
                      disabled={!sheets.online}
                      onClick={() => toggle(c.id + "edit")}
                    >
                      {edit ? "Concluir" : "Recursos"}
                    </button>
                    <button
                      type="button"
                      aria-expanded={manage}
                      onClick={() => toggle(c.id + "manage")}
                    >
                      {manage ? "Fechar" : "Gerenciar"}
                    </button>
                  </div>
                  <div className="management" hidden={!manage}>
                    <InviteControls
                      person={c}
                      refresh={refresh}
                      visible={manage}
                    />
                    {manage && (
                      <details>
                        <summary>Arquivar personagem</summary>
                        <p>
                          Encerra o vínculo e cancela o convite. A ficha e o
                          histórico ficam guardados.
                        </p>
                        <button
                          type="button"
                          disabled={pending}
                          className="archive"
                          onClick={() => archive(c, true)}
                        >
                          Confirmar arquivamento
                        </button>
                        {error?.id === c.id && (
                          <p role="alert">{error.message}</p>
                        )}
                      </details>
                    )}
                  </div>
                </>
              )}
            </article>
          );
        })}
      </div>
      {director && !!archived.length && (
        <details className="archives">
          <summary>Arquivados ({archived.length})</summary>
          <p>Ao restaurar, gere um novo convite para o jogador.</p>
          {archived.map((c) => (
            <div key={c.id}>
              <b>{c.name}</b>
              <button
                type="button"
                disabled={pending}
                onClick={() => archive(c, false)}
              >
                Restaurar
              </button>
              {error?.id === c.id && <p role="alert">{error.message}</p>}
            </div>
          ))}
        </details>
      )}
    </>
  );
}
