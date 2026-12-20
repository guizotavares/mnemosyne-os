import { confirmAction } from "./confirmAction";
import {useAppLifecycle, useKeyboardViewport} from "./useAppLifecycle";
import { Session } from "./Session";
import { persist, read } from "./local";
import { Workbench } from "./Workbench";
import "./v2.css";
import { LinkEmail, Restore } from "./Continuity";
import { SaveState } from "./SheetStatus";
import { Sheet } from "./Sheet";
import { useSheets } from "./useSheets";
import { InviteControls, type Member, Team } from "./Team";
import { Roller } from "./Roller";
import {
  Component,
  type FormEvent,
  type ReactNode,
  type RefObject,
  useCallback,
  useEffect,
  useRef,
  useState,
} from "react";
import { lazy, Suspense } from "react";
import { createRoot } from "react-dom/client";
import {
  type Access,
  type Character,
  command,
  db,
  identify,
  resumeAuthentication,
  invite,
} from "./api";
import { recovering, Recovery } from "./Recovery";
import "./style.css";
import "./styles/tokens.css";
import "./styles/components.css";

function Brand() {
  return (
    <div className="brand">
      <svg viewBox="0 0 50 36" aria-hidden="true">
        <path
          fill="currentColor"
          d="M1 32 12 4h7l5 15L35 4h8l5 28h-8l-3-17-13 17h-3l-6-17-7 17Z"
        />
      </svg>
      <b>MNEMOSYNE</b>
      <span>OS</span>
    </div>
  );
}
function message(e: unknown) {
  return e instanceof Error ? e.message : "A operação não foi concluída.";
}
function ButtonForm({
  label,
  initial = "",
  onSubmit,
  submit,
  onEdit,
  onDirty,
}: {
  label: string;
  initial?: string;
  onSubmit: (name: string) => Promise<void>;
  submit: string;
  onEdit?: () => void;
  onDirty: (dirty: boolean) => void;
}) {
  const [value, setValue] = useState(initial),
    [pending, setPending] = useState(false),
    [error, setError] = useState("");
  const dirty = useRef(false);
  useEffect(() => {
    const warn = (e: BeforeUnloadEvent) => {
      if (!dirty.current) return;
      e.preventDefault();
      e.returnValue = true;
    };
    window.addEventListener("beforeunload", warn);
    return () => {
      window.removeEventListener("beforeunload", warn);
      onDirty(false);
    };
  }, [onDirty]);
  useEffect(() => {
    if (!dirty.current) setValue(initial);
  }, [initial]);
  async function save(event: FormEvent) {
    event.preventDefault();
    if (pending) return;
    if (!value.trim()) {
      setError("Informe um nome para o personagem.");
      return;
    }
    setPending(true);
    setError("");
    try {
      await onSubmit(value.trim());
      dirty.current = false;
      onDirty(false);
      setValue(value.trim());
    } catch (e) {
      setError(message(e));
    } finally {
      setPending(false);
    }
  }
  return (
    <form onSubmit={save}>
      <label>
        {label}
        <input
          required
          maxLength={100}
          readOnly={pending}
          value={value}
          onChange={(e) => {
            if (!dirty.current) onEdit?.();
            dirty.current = e.target.value !== initial;
            onDirty(dirty.current);
            setValue(e.target.value);
          }}
        />
      </label>
      <button type="submit" className="accent" disabled={pending}>
        {pending ? "Salvando…" : submit}
      </button>
      {error && <p role="alert">{error}</p>}
    </form>
  );
}
function Login() {
  const [forgot, setForgot] = useState(false);
  const [email, setEmail] = useState(""),
    [password, setPassword] = useState(""),
    [error, setError] = useState(""),
    [busy, setBusy] = useState(false);
  if (forgot) return <Recovery initialEmail={email} />;
  async function enter(e: FormEvent) {
    e.preventDefault();
    if (busy) return;
    setBusy(true);
    setError("");
    try {
      const result = await db!.auth.signInWithPassword({
        email: email.trim(),
        password,
      });
      if (result.error) throw result.error;
    } catch {
      setError("Confira o e-mail, a senha e a conexão.");
    } finally {
      setBusy(false);
    }
  }
  return (
    <section className="gate">
      <span className="rule" />
      <h1>Acesso à mesa</h1>
      <p className="muted">
        No primeiro acesso, use o convite do seu personagem.
      </p>
      <form onSubmit={enter}>
        <label>
          E-mail
          <input
            type="email"
            autoComplete="username"
            required
            value={email}
            onChange={(e) => setEmail(e.target.value)}
          />
        </label>
        <label>
          Senha
          <input
            type="password"
            autoComplete="current-password"
            required
            value={password}
            onChange={(e) => setPassword(e.target.value)}
          />
        </label>
        <button type="submit" className="accent" disabled={busy}>
          {busy ? "Entrando…" : "Entrar"}
        </button>
        <button type="button" disabled={busy} onClick={() => setForgot(true)}>
          Esqueci minha senha
        </button>
        {error && <p role="alert">{error}</p>}
      </form>
    </section>
  );
}
function Invitation({ token, onDone }: { token: string; onDone: () => void }) {
  const [account, setAccount] = useState<"new" | "return" | null>(null);
  const [guest, setGuest] = useState(false);
  const [notice, notify] = useState("");
  const [attempt, retry] = useState(0);
  const [name, setName] = useState(""),
    [error, setError] = useState(""),
    [busy, setBusy] = useState(false);
  useEffect(() => {
    let live = true;
    setError("");
    async function preview() {
      if (!/^[0-9a-f]{64}$/.test(token)) {
        throw new Error("Link de convite inválido.");
      }
      const { data, error } = await db!.auth.getSession();
      if (error) throw error;
      if (!data.session) {
        const result = await db!.auth.signInAnonymously();
        if (result.error) {
          throw new Error(
            "Entrada indisponível. Tente mais tarde ou fale com o Diretor.",
          );
        }
      }
      setGuest(!!(await db!.auth.getSession()).data.session?.user.is_anonymous);
      const info = await command("peek", { token });
      if (live) setName(info.name);
    }
    preview().catch((e) => {
      if (live) setError(message(e));
    });
    return () => {
      live = false;
    };
  }, [token, attempt]);
  async function register(form: HTMLFormElement) {
    if (busy) return;
    setBusy(true);
    setError("");
    notify("");
    const fields = new FormData(form);
    const params = {
      email: String(fields.get("email")).trim(),
      password: String(fields.get("password")),
    };
    try {
      const res = account === "new"
        ? await db!.auth.signUp({
          ...params,
          options: { emailRedirectTo: location.origin + "/" },
        })
        : await db!.auth.signInWithPassword(params);
      if (res.error) throw res.error;
      if (!res.data.session) {
        setAccount("return");
        notify("Confirme o e-mail e entre aqui para concluir o vínculo.");
        return;
      }
      setGuest(false);
      setAccount(null);
    } catch {
      setError("Confira seu e-mail e senha ou use a recuperação de acesso.");
    } finally {
      setBusy(false);
    }
  }
  async function enter() {
    if (busy) return;
    setBusy(true);
    setError("");
    try {
      await command("redeem", { token });
      onDone();
    } catch (e) {
      if (await identify().catch(() => null)) onDone();
      else setError(message(e));
    } finally {
      setBusy(false);
    }
  }
  return (
    <section className="gate">
      <span className="rule" />
      <h1>{name || "Convite da mesa"}</h1>
      {name && guest && (
        <>
          <p>Vincule uma conta para voltar em outro dispositivo.</p>
          <div className="sc-row">
            <button
              type="button"
              disabled={busy}
              onClick={() => setAccount("new")}
            >
              Criar conta
            </button>
            <button
              type="button"
              disabled={busy}
              onClick={() => setAccount("return")}
            >
              Já tenho conta
            </button>
          </div>
          {account && (
            <form
              onSubmit={(e) => {
                e.preventDefault();
                void register(e.currentTarget);
              }}
            >
              <label>
                E-mail<input
                  required
                  type="email"
                  name="email"
                  autoComplete="email"
                />
              </label>
              <label>
                Senha<input
                  required
                  type="password"
                  name="password"
                  minLength={8}
                  autoComplete={account === "new"
                    ? "new-password"
                    : "current-password"}
                />
              </label>
              <button type="submit" disabled={busy} className="accent">
                {account === "new" ? "Cadastrar e-mail" : "Confirmar conta"}
              </button>
            </form>
          )}
          {notice && <p role="status">{notice}</p>}
        </>
      )}
      {name && !account && (
        <button
          type="button"
          className="accent"
          onClick={enter}
          disabled={busy}
        >
          {busy
            ? "Entrando…"
            : guest
            ? "Entrar neste aparelho"
            : "Vincular personagem"}
        </button>
      )}
      {!error && !name && <p role="status">Conferindo convite…</p>}
      {error && <p role="alert">{error}</p>}
      {error && !name && /^[0-9a-f]{64}$/.test(token) &&
        (
          <button type="button" onClick={() => retry(attempt + 1)}>
            Conferir novamente
          </button>
        )}
      {error && <button type="button" onClick={onDone}>Voltar à mesa</button>}
    </section>
  );
}
function Editor({
  person,
  refresh,
  onDirty,
}: {
  onDirty: (dirty: boolean) => void;
  person: Character;
  refresh: () => Promise<void>;
}) {
  const [baseline, setBaseline] = useState(person.version);
  return (
    <ButtonForm
      label="Nome / Codinome"
      initial={person.name}
      submit="Salvar nome"
      onDirty={onDirty}
      onEdit={() => setBaseline(person.version)}
      onSubmit={async (name) => {
        const { error } = await db!.rpc("rename_character", {
          p_id: person.id,
          p_name: name,
          p_version: baseline,
        });
        if (error) {
          if (error.code === "40001") {
            const { data } = await db!
              .from("characters")
              .select("name,version")
              .eq("id", person.id)
              .maybeSingle();
            if (data) {
              setBaseline(data.version);
              throw new Error(
                "O nome atual é " +
                  data.name +
                  ". Confira sua edição antes de salvar novamente.",
              );
            }
          }
          throw new Error("Não foi possível salvar o nome.");
        }
        setBaseline(baseline + 1);
        await refresh();
      }}
    />
  );
}
const Scenes = lazy(() => import("./Scenes"));
class ModuleBoundary
  extends Component<{ children: ReactNode; label: string }, { failed: boolean }> {
  state = { failed: false };
  static getDerivedStateFromError() {
    return { failed: true };
  }
  render() {
    if (!this.state.failed) return this.props.children;
    return (
      <section className="gate">
        <h2>Não foi possível abrir: {this.props.label}</h2>
        <p role="alert">
          As outras áreas da mesa continuam disponíveis. Tente reabrir este módulo.
        </p>
        <button type="button" onClick={() => this.setState({ failed: false })}>
          Reabrir módulo
        </button>
      </section>
    );
  }
}
const paths = {
  Ficha: "M5 3h14v18H5z M9 8h6M9 12h6M9 16h3",
  Equipe:
    "M2 21a7 7 0 0 1 14 0M9 4a4 4 0 1 1 0 8 4 4 0 1 1 0-8M16 4a4 4 0 0 1 0 8M17 14a6 6 0 0 1 5 6",
  Cena: "M3 10h18v11H3z M3 10 2 6l18-4 1 4z M7 5l3 3M13 4l3 3",
  Netrunning: "M2 9h6v6H2z M16 2h6v6h-6z M16 16h6v6h-6z M8 12l8-7M8 12l8 7",
  Histórico: "M4 6v5h5 M4 11a9 9 0 1 1 2 7 M12 7v6l4 2",
  Dados: "M3 3h18v18H3z M7 7h1M16 7h1M11 12h2M7 17h1M16 17h1",
  "Preparar cena": "M4 16 17 3l4 4L8 20l-5 1zM14 6l4 4",
  "Hub do Diretor": "M3 4h18v16H3z M3 9h18 M10 9v11 M6 6.5h1M10 6.5h1",
};
function NavIcon({ name }: { name: keyof typeof paths }) {
  return (
    <>
      <svg
        aria-hidden="true"
        width="18"
        height="18"
        viewBox="0 0 24 24"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.6"
        strokeLinecap="round"
        strokeLinejoin="round"
      >
        <path d={paths[name]} />
      </svg>
      {name}
    </>
  );
}
function Table({ access, onRevoke, pending, uid, onLeave, leaving }: {
  uid: string;
  access: Access;
  onRevoke: () => void;
  onLeave: () => Promise<void>;
  leaving: boolean;
  pending: RefObject<() => boolean>;
}) {
  useAppLifecycle();
  const sheets = useSheets(uid, access.character_id);
  const sceneDirty = useRef(false);
  const nameDirty = useRef(false);
  const onNameDirty = useCallback((dirty: boolean) => {
    nameDirty.current = dirty;
  }, []);
  const canCloseName = () =>
    !nameDirty.current || confirm("Descartar o nome não salvo?");
  const onDirty = useCallback((dirty: boolean) => {
    sceneDirty.current = dirty;
  }, []);
  useEffect(() => {
    pending.current = () =>
      sceneDirty.current || nameDirty.current || sheets.edits.size > 0 || sheets.inProgress.size > 0;
    return () => {
      pending.current = () => false;
    };
  }, [sheets, pending]);
  const navigationKey = "mn.navigation." + sheets.scope;
  const director = access.role === "director";
  const [area, setArea] = useState<"table" | "scene" | "hub">(() => {
    const saved = read<string>(navigationKey + ".area", "table");
    return saved === "hub" && director ? "hub" : saved === "scene" ? "scene" : "table";
  });
  const [destination, go] = useState<{ page: "net" | "live" | "prepare" }>({
    page: read<"net" | "live" | "prepare">(navigationKey + ".page", "live"),
  });
  const [last, remember] = useState<string | null>(() =>
    read("mn.last." + sheets.scope, null)
  );
  const [visited, visit] = useState(area === "scene");
  const [people, setPeople] = useState<Member[]>([]),
    [selected, select] = useState<string | null>(() => access.character_id ?? read(navigationKey + ".selected", null)),
    [adding, add] = useState(false),
    [sync, setSync] = useState("Conectando…");
  useEffect(() => {
    persist(navigationKey + ".area", area);
    persist(navigationKey + ".page", destination.page);
    persist(navigationKey + ".selected", selected);
  }, [navigationKey, area, destination.page, selected]);
  const seq = useRef(0),
    subscribed = useRef(false);
  const refresh = useCallback(async () => {
    const n = ++seq.current;
    try {
      const rights = await identify();
      if (n !== seq.current) return;
      if (
        !rights ||
        rights.role !== access.role ||
        rights.character_id !== access.character_id
      ) {
        onRevoke();
        return;
      }
      const { data, error } = director ? await db!.rpc("team_admin") : await db!
        .from("characters")
        .select("id,name,version")
        .order("name")
        .order("id");
      if (n !== seq.current) return;
      if (error) throw error;
      setPeople(data);
      select((id) =>
        id && data.some((c: Member) => c.id === id && c.status !== "archived")
          ? id
          : null
      );
      setSync(subscribed.current ? "" : "Reconectando…");
    } catch {
      if (n === seq.current) {
        setSync(navigator.onLine ? "Falha na sincronização" : "Offline");
      }
    }
  }, [access, onRevoke]);
  useEffect(() => {
    const channel = db!
      .channel("mesa-fundacao")
      .on(
        "postgres_changes",
        { event: "*", schema: "public", table: "characters" },
        () => void refresh(),
      )
      .subscribe((status) => {
        subscribed.current = status === "SUBSCRIBED";
        if (subscribed.current) void refresh();
        else setSync(navigator.onLine ? "Reconectando…" : "Offline");
      });
    const offline = () => {
      seq.current++;
      setSync("Offline");
    };
    const resume = () => {
      if (!document.hidden && navigator.onLine) void refresh();
    };
    void refresh();
    const timer = setInterval(resume, 15000);
    window.addEventListener("offline", offline);
    window.addEventListener("mn-sync", resume);
    return () => {
      seq.current++;
      clearInterval(timer);
      window.removeEventListener("offline", offline);
      window.removeEventListener("mn-sync", resume);
      void db!.removeChannel(channel);
    };
  }, [refresh]);
  const person = people.find((c) =>
    c.id === selected && c.status !== "archived"
  );
  const mine = access.character_id ??
    people.find((c) => c.id === last && c.status !== "archived")?.id ??
    people.find((c) => c.status !== "archived")?.id;
  const scene = area === "scene";
  const where = area === "hub" && director ? "Hub do Diretor" : scene
    ? (destination.page === "net"
      ? "Netrunning"
      : destination.page === "prepare"
      ? "Preparar cena"
      : "Cena")
    : person
    ? "Ficha"
    : "Equipe";
  function openHub() {
    if (director && canCloseName()) setArea("hub");
  }
  function navigate(page: typeof destination.page) {
    visit(true);
    setArea("scene");
    // Returning to Cena must not replace an editor already mounted there.
    if (page !== destination.page || page === "prepare") go({ page });
  }
  useEffect(() => {
    if (person) {
      remember(person.id);
      persist("mn.last." + sheets.scope, person.id);
    }
    // NET is a fixed-height workspace, never restore a previous page scroll.
    if (where === "Netrunning") {
      window.scrollTo(0, 0);
      const frame = requestAnimationFrame(() => window.scrollTo(0, 0));
      return () => cancelAnimationFrame(frame);
    }
    const k = "mn.scroll." + sheets.scope + "." + where + "." +
      (person?.id ?? "");
    let timer = 0, y: number | undefined;
    const save = () => {
      clearTimeout(timer);
      y = window.scrollY;
      timer = window.setTimeout(() => persist(k, y), 100);
    };
    const frame = requestAnimationFrame(() => window.scrollTo(0, read(k, 0)));
    window.addEventListener("scroll", save);
    return () => {
      window.removeEventListener("scroll", save);
      cancelAnimationFrame(frame);
      if (y !== undefined) persist(k, y);
      clearTimeout(timer);
    };
  }, [person?.id, where, sheets.scope]);
  return (
    <section className="workspace">
      <div className="topline">
        {director ? (
          <button type="button" className="hub-mobile-link" aria-pressed={where === "Hub do Diretor"}
            aria-label="Hub do Diretor" onClick={openHub}>
            Hub
          </button>
        ) : (
          <ModuleBoundary label="Sessão">
            <Session director={false} people={people} own={access.character_id} sheets={sheets} />
          </ModuleBoundary>
        )}
        <ModuleBoundary label="Ferramentas">
        <Workbench
          store={sheets}
          director={director}
          sync={sync}
          blocked={() => pending.current()}
          onLeave={onLeave}
          leaving={leaving}
        />
        </ModuleBoundary>
        {sheets.confirmed && !sheets.edits.size && !sheets.inProgress.size && !sheets.failed && !sync && (
          <small className="save-status">✓ Salvo</small>
        )}
      </div>
      <div>
        <ModuleBoundary label="Rolador">
        <Roller
          sheets={sheets}
          people={people}
          own={access.character_id}
          uid={uid}
          director={director}
          bullets={access.character_id
            ? Number(sheets.rows(access.character_id).bullets ?? 1)
            : undefined}
        />
        </ModuleBoundary>
        <nav aria-label="Navegação da mesa" className="mesa-nav">
          <small>Mesa</small>
          <button
            type="button"
            aria-pressed={where === "Ficha"}
            disabled={!mine}
            onClick={() => {
              if (mine && canCloseName()) {
                setArea("table");
                add(false);
                select(mine);
              }
            }}
          >
            <NavIcon name="Ficha" />
          </button>
          <button
            type="button"
            aria-pressed={where === "Equipe"}
            onClick={() => {
              if (!canCloseName()) return;
              setArea("table");
              select(null);
              void refresh();
            }}
          >
            <NavIcon name="Equipe" />
          </button>
          <button
            type="button"
            aria-pressed={where === "Cena"}
            onClick={() => navigate("live")}
          >
            <NavIcon name="Cena" />
          </button>
          <button
            type="button"
            aria-pressed={where === "Netrunning"}
            onClick={() => navigate("net")}
          >
            <NavIcon name="Netrunning" />
          </button>
          <button
            type="button"
            onClick={() => window.dispatchEvent(new Event("mn-dice"))}
          >
            <NavIcon name="Dados" />
          </button>
          <button
            type="button"
            onClick={() => window.dispatchEvent(new Event("mn-history"))}
          >
            <NavIcon name="Histórico" />
          </button>
          {director && (
            <>
              <small>Diretor</small>
              <button
                type="button"
                className="prepare-link"
                aria-pressed={where === "Preparar cena"}
                onClick={() => navigate("prepare")}
              >
                <NavIcon name="Preparar cena" />
              </button>
              <button type="button" className="hub-link" aria-pressed={where === "Hub do Diretor"} onClick={openHub}>
                <NavIcon name="Hub do Diretor" />
              </button>
            </>
          )}
        </nav>
      </div>
      <SaveState store={sheets} people={people} />
      {director && <div hidden={area !== "hub"}>
        <ModuleBoundary label="Hub do Diretor">
          <Session director people={people} own={access.character_id} sheets={sheets} />
        </ModuleBoundary>
      </div>}
      {visited && (
        <div hidden={area !== "scene"}>
          <ModuleBoundary label="Cena">
            <Suspense fallback={<p>Abrindo cena…</p>}>
              <Scenes
                sheets={sheets}
                own={access.character_id}
                openNet={() => navigate("net")}
                destination={destination}
                onDirty={onDirty}
                active={area === "scene"}
                director={director}
                people={people}
              />
            </Suspense>
          </ModuleBoundary>
        </div>
      )}
      <div hidden={area !== "table"}>
        {!person && (
          <div className="title team-title">
            <div>
              <span className="rule" />
              <h1>Equipe</h1>
            </div>
            {director && (
              <div className="team-actions">
                {!adding && (
                  <Restore
                    open={async (id) => {
                      await refresh();
                      select(id);
                    }}
                  />
                )}
                <button
                  type="button"
                  className="accent"
                  onClick={() => {
                    if (!adding || canCloseName()) add(!adding);
                  }}
                >
                  {adding ? "Fechar" : "+ Personagem"}
                </button>
              </div>
            )}
          </div>
        )}
        {sync && (
          <p role="status" className="status">
            {sync}
          </p>
        )}

        {adding && !person && director && (
          <div className="panel">
            <h2>Novo personagem</h2>
            <ButtonForm
              label="Nome / Codinome"
              submit="Criar personagem"
              onDirty={onNameDirty}
              onSubmit={async (name) => {
                const { data, error } = await db!.rpc("create_character", {
                  p_name: name,
                });
                if (error) {
                  throw new Error("Não foi possível criar o personagem.");
                }
                add(false);
                await refresh();
                select(data);
              }}
            />
          </div>
        )}
        {person
          ? (
            <article key={person.id}>
              <ModuleBoundary label="Ficha">
              <Sheet
                canClose={canCloseName}
                person={person}
                store={sheets}
                editable={director || person.id === access.character_id}
                editor={
                  <Editor
                    person={person}
                    refresh={refresh}
                    onDirty={onNameDirty}
                  />
                }
              />
              </ModuleBoundary>
              {director && <InviteControls person={person} refresh={refresh} />}
            </article>
          )
          : (
            <ModuleBoundary label="Equipe">
        <Team
              people={people}
              director={director}
              own={access.character_id}
              sheets={sheets}
              open={(id) => {
                if (canCloseName()) {
                  add(false);
                  select(id);
                }
              }}
              refresh={refresh}
              empty={!sync && !adding}
            />
        </ModuleBoundary>
          )}
      </div>
    </section>
  );
}
function App() {
  useKeyboardViewport();
  const [inviting, setInviting] = useState(invite !== undefined),
    [access, setAccess] = useState<Access | null>(null),
    [user, setUser] = useState<string | null>(null),
    [loading, setLoading] = useState(!!db),
    [error, setError] = useState("");
  const retryAccess = useRef<() => void>(() => {});
  const pending = useRef(() => false);
  const [anonymous, anonymousNow] = useState(false);
  const [leaving, setLeaving] = useState(false);
  const [exitFailure, setExitFailure] = useState(false);
  async function leave() {
    if (
      anonymous && access &&
      !await confirmAction(
        "Acesso sem e-mail. Ao sair, será necessário outro convite do Diretor. Sair mesmo assim?",
      )
    ) return;
    if (
      leaving ||
      (pending.current() &&
        !await confirmAction("Há alterações pendentes. Sair sem salvar?"))
    ) return;
    setLeaving(true);
    setExitFailure(false);
    try {
      const result = await db!.auth.signOut({ scope: "local" });
      if (result.error) throw result.error;
    } catch {
      setExitFailure(true);
    } finally {
      setLeaving(false);
    }
  }
  const revoke = useCallback(() => {
    setError("");
    setAccess(null);
  }, []);
  useEffect(() => {
    if (!db || inviting || recovering) return;
    let live = true,
      revision = 0,
      currentUser: string | null = null;
    async function load(uid: string | null) {
      const v = ++revision;
      // An account change invalidates the previous table immediately. A token
      // refresh for the same user must keep local edits while we revalidate.
      if (uid !== currentUser) {
        currentUser = uid;
        setAccess(null);
        setUser(uid);
        setExitFailure(false);
        setError("");
        setLoading(!!uid);
      }
      try {
        const rights = uid ? await identify() : null;
        if (live && v === revision) {
          setAccess((old) =>
            old?.role === rights?.role &&
              old?.character_id === rights?.character_id
              ? old
              : rights
          );
          setError("");
        }
      } catch (e) {
        if (live && v === revision) {
          setError(message(e));
        }
      } finally {
        if (live && v === revision) setLoading(false);
      }
    }
    const { data } = db.auth.onAuthStateChange((_event, s) => {
      // Supabase releases its Auth lock after the callback returns.
      setTimeout(() => {
        if (live) {
          anonymousNow(!!s?.user.is_anonymous);
          void load(s?.user.id ?? null);
        }
      }, 0);
    });
    const retry = () => {
      void resumeAuthentication().then((ok) => {
        if (live && ok && currentUser) void load(currentUser);
      });
    };
    retryAccess.current = retry;
    window.addEventListener("online", retry);
    return () => {
      live = false;
      retryAccess.current = () => {};
      window.removeEventListener("online", retry);
      data.subscription.unsubscribe();
    };
  }, [inviting]);
  return (
    <>
      <header>
        <Brand />
        {access && (
          <span className="role">
            {access.role === "director" ? "Diretor" : "Jogador"}
          </span>
        )}
        {user && !inviting && (!access || loading || recovering || !!error) && (
          <button type="button" onClick={leave} disabled={leaving}>
            Sair
          </button>
        )}
      </header>
      <main>
        {exitFailure && (
          <p role="alert">
            Não foi possível sair. Confira a conexão e tente de novo.
          </p>
        )}
        {!db
          ? (
            <section className="gate">
              <span className="rule" />
              <h1>Conectar a mesa</h1>
              <p>
                Preencha a URL e a chave publicável do Supabase em{" "}
                <code>config.js</code> para abrir a mesa.
              </p>
            </section>
          )
          : recovering
          ? <Recovery />
          : inviting
          ? (
            <Invitation
              token={invite!}
              onDone={() => {
                setLoading(true);
                setInviting(false);
              }}
            />
          )
          : loading && !access
          ? <p role="status">Abrindo a mesa…</p>
          : error && !access
          ? (
            <section className="gate">
              <p role="alert">{error}</p>
              <button type="button" onClick={() => retryAccess.current()}>
                Tentar novamente
              </button>
            </section>
          )
          : access
          ? (
            <Table
              uid={user!}
              key={JSON.stringify([user, access.role, access.character_id])}
              pending={pending}
              access={access}
              onRevoke={revoke}
              onLeave={leave}
              leaving={leaving}
            />
          )
          : user
          ? (
            <section className="gate">
              <h1>Sem vínculo ativo</h1>
              <p>
                Entre pelo convite do seu personagem. Se o vínculo expirou, peça
                um novo link ao Diretor.
              </p>
            </section>
          )
          : <Login />}
        {anonymous && access && <LinkEmail />}
      </main>
    </>
  );
}
createRoot(document.getElementById("root")!).render(<App />);

if (
  "serviceWorker" in navigator && window.isSecureContext &&
  location.protocol !== "file:"
) {
  window.addEventListener(
    "load",
    () =>
      void navigator.serviceWorker.register("/sw.js", {
        updateViaCache: "none",
      }).catch(() => {}),
    { once: true },
  );
}
