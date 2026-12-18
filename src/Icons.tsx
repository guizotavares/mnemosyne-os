import { useState } from "react";
let cache: string[] = [];
export function Icon({ value }: { value: unknown }) {
  const v = String(value ?? "");
  return /^gi\d{1,5}$/.test(v)
    ? (
      <svg className="gi" aria-hidden="true" viewBox="0 0 512 512">
        <use
          href={"/gi/" + Math.floor(+v.slice(2) / 64) + ".svg#g" + v.slice(2)}
        />
      </svg>
    )
    : <>{v}</>;
}
export function Picker(
  { value, set }: { value: unknown; set: (v: string) => void },
) {
  const [open, toggle] = useState(false),
    [names, list] = useState(cache),
    [query, search] = useState(""),
    [limit, more] = useState(48),
    [error, fail] = useState(false);
  const aliases: Record<string, string> = {
    espada: "sword",
    arma: "gun",
    carro: "car",
    escudo: "shield",
    armadura: "armor",
    caveira: "skull",
    olho: "eye",
    fogo: "fire",
    coração: "heart",
    cerebro: "brain",
    chip: "chip",
    computador: "computer",
    espingarda: "shotgun",
    pistola: "pistol",
    moto: "motor",
    robo: "robot",
    faca: "knife",
    chave: "key",
    sangue: "blood",
    mão: "hand",
    livro: "book",
    bolsa: "bag",
    câmera: "camera",
  };
  const q = query.toLowerCase().trim().replaceAll(" ", "-");
  const matches = names.map((n, i) => ({ n, i })).filter(({ n }) =>
    n.includes(q) || !!aliases[q] && n.includes(aliases[q])
  );
  function pick(v: string) {
    set(v);
    toggle(false);
  }
  return (
    <div className="gi-picker">
      <button
        type="button"
        aria-expanded={open}
        aria-label={open ? "Fechar seletor de ícones" : "Alterar ícone"}
        title={open ? "Fechar seletor de ícones" : "Alterar ícone"}
        onClick={async () => {
          toggle(!open);
          if (!open) {
            fail(false);
            try {
              if (!cache.length) {cache =
                  await (await fetch("/gi/catalog.json")).json();}
              list(cache);
            } catch {
              fail(true);
            }
          }
        }}
      >
        {value ? <Icon value={value} /> : (
          <svg width="28" height="28" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
            <rect x="3" y="3" width="18" height="18" rx="3" />
            <circle cx="8.5" cy="8.5" r="1.5" />
            <path d="m3 17 5-5 4 4 4-5 5 6" />
          </svg>
        )}
      </button>
      {open && (
        <div className="gi-panel">
          <input
            type="search"
            aria-label="Buscar ícone"
            placeholder="Buscar · sword, chip, caveira…"
            value={query}
            onChange={(e) => {
              search(e.target.value);
              more(48);
            }}
          />
          <button
            type="button"
            onClick={() => pick("")}
          >
            Padrão
          </button>
          <div className="gi-grid">
            {matches.slice(0, limit).map(({ n, i }) => (
              <button
                type="button"
                key={i}
                title={n}
                aria-label={n}
                aria-pressed={value === "gi" + i}
                onClick={() => pick("gi" + i)}
              >
                <Icon value={"gi" + i} />
              </button>
            ))}
          </div>
          {error
            ? "Falha ao carregar. Feche e tente de novo."
            : !names.length
            ? "Carregando…"
            : !matches.length
            ? "Nenhum resultado. Tente em inglês."
            : matches.length > limit && (
              <button
                type="button"
                onClick={() => more(limit + 48)}
              >
                Mais ícones
              </button>
            )}
          <small>
            {names[Number(String(value).slice(2))] &&
                String(value).startsWith("gi")
              ? names[Number(String(value).slice(2))] + " · "
              : ""}
            <a href="https://game-icons.net/" target="_blank" rel="noreferrer">
              Game-icons.net
            </a>{" "}
            ·{" "}
            <a
              href="https://creativecommons.org/licenses/by/3.0/"
              target="_blank"
              rel="noreferrer"
            >
              CC BY 3.0
            </a>{" "}
            · cores adaptadas
          </small>
        </div>
      )}
    </div>
  );
}
export function Portrait(
  { value, fallback }: { value: unknown; fallback: string },
) {
  return (
    <span className="seal">
      {typeof value === "string" && value.startsWith("data:image/jpeg;base64,")
        ? <img alt="" src={value} />
        : fallback}
    </span>
  );
}
export function Upload(
  { value, set, caption = "Imagem do personagem" }: {
    value: string;
    set: (v: string) => void;
    caption?: string;
  },
) {
  const [error, fail] = useState("");
  return (
    <div className="wide">
      <label>
        {caption}
        <input
          type="file"
          accept="image/jpeg,image/png,image/webp"
          onChange={async (e) => {
            const file = e.target.files?.[0];
            e.target.value = "";
            if (!file) return;
            fail("");
            try {
              if (
                file.size > 10485760 ||
                !/^image\/(jpeg|png|webp)$/.test(file.type)
              ) throw Error();
              const img = await createImageBitmap(file);
              const canvas = document.createElement("canvas");
              const portrait = caption === "Imagem do personagem";
              const ratio = portrait
                ? 1
                : Math.min(1, 720 / Math.max(img.width, img.height));
              canvas.width = portrait
                ? 384
                : Math.max(1, Math.round(img.width * ratio));
              canvas.height = portrait
                ? 384
                : Math.max(1, Math.round(img.height * ratio));
              const size = Math.min(img.width, img.height);
              canvas.getContext("2d")!.drawImage(
                img,
                portrait ? (img.width - size) / 2 : 0,
                portrait ? (img.height - size) / 2 : 0,
                portrait ? size : img.width,
                portrait ? size : img.height,
                0,
                0,
                canvas.width,
                canvas.height,
              );
              img.close();
              const data = canvas.toDataURL("image/jpeg", .82);
              if (data.length > 240000) throw Error();
              set(data);
            } catch {
              fail("Escolha uma imagem JPG, PNG ou WebP de até 10 MB.");
            }
          }}
        />
      </label>
      {value && (
        <>
          <Portrait value={value} fallback="" />
          <button type="button" onClick={() => set("")}>Remover imagem</button>
        </>
      )}
      {error && <p role="alert">{error}</p>}
    </div>
  );
}
