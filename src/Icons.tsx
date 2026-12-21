import { type ReactNode, useState } from "react";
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
  { value, set, fallback }: { value: unknown; set: (v: string) => void; fallback?: ReactNode },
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
        {value ? <Icon value={value} /> : fallback ?? (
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
export function Upload({ value, set, caption = "Imagem do personagem", mode = "portrait" }: {
  value: string; set: (v: string) => void; caption?: string; mode?: "portrait" | "free";
}) {
  const [error, fail] = useState("");
  const [source, select] = useState("");
  const [zoom, resize] = useState(1);
  const [x, moveX] = useState(50);
  const [y, moveY] = useState(50);
  const [dimensions, measure] = useState({ width: 1, height: 1 });
  const portrait = mode === "portrait";
  const begin = (src: string) => { fail(""); resize(1); moveX(50); moveY(50); select(src); };
  const ratio = portrait ? 3 / 4 : dimensions.width / dimensions.height;
  const cropWidth = Math.min(dimensions.width, dimensions.height * ratio) / zoom;
  const cropHeight = cropWidth / ratio;
  const save = async () => {
    try {
      const img = new Image();
      img.src = source;
      await img.decode();
      const canvas = document.createElement("canvas");
      canvas.width = portrait ? 384 : Math.max(1, Math.round(Math.min(720, cropWidth, 720 * ratio)));
      canvas.height = Math.max(1, Math.round(canvas.width / ratio));
      const ctx = canvas.getContext("2d");
      if (!ctx) throw Error();
      ctx.fillStyle = "#14121c";
      ctx.fillRect(0, 0, canvas.width, canvas.height);
      ctx.drawImage(img, (img.width - cropWidth) * x / 100, (img.height - cropHeight) * y / 100, cropWidth, cropHeight, 0, 0, canvas.width, canvas.height);
      let data = canvas.toDataURL("image/jpeg", .82);
      for (const quality of [.7, .55, .4]) {
        if (data.length <= 240000) break;
        data = canvas.toDataURL("image/jpeg", quality);
      }
      if (data.length > 240000) throw Error();
      set(data); select(""); fail("");
    } catch { fail("Não foi possível processar a imagem."); }
  };
  return <div className="wide image-upload">
    <label>{caption}<input type="file" accept="image/jpeg,image/png,image/webp" onChange={async e => {
      const file = e.target.files?.[0]; e.target.value = "";
      if (!file) return;
      try {
        if (file.size > 10485760 || !/^image\/(jpeg|png|webp)$/.test(file.type)) throw Error();
        const reader = new FileReader();
        reader.onload = () => begin(String(reader.result));
        reader.onerror = () => fail("Não foi possível ler a imagem.");
        reader.readAsDataURL(file);
      } catch { fail("Escolha uma imagem JPG, PNG ou WebP de até 10 MB."); }
    }} /></label>
    {value && <><Portrait value={value} fallback="" /><button type="button" onClick={() => begin(value)}>Ajustar imagem</button><button type="button" onClick={() => { set(""); select(""); }}>Remover imagem</button></>}
    {source && <div className="image-adjust" role="group" aria-label="Ajustar enquadramento">
      <div className="image-adjust-preview" style={{ aspectRatio: ratio }}>
        <img src={source} alt="Prévia do enquadramento" onLoad={e => measure({ width: e.currentTarget.naturalWidth, height: e.currentTarget.naturalHeight })} style={{ width: (dimensions.width / cropWidth * 100) + "%", height: (dimensions.height / cropHeight * 100) + "%", left: -(dimensions.width / cropWidth - 1) * x + "%", top: -(dimensions.height / cropHeight - 1) * y + "%" }} />
      </div>
      <label>Zoom<input type="range" min={1} max={3} step={.05} value={zoom} onChange={e => resize(+e.target.value)} /></label>
      <label>Horizontal<input type="range" min={0} max={100} value={x} onChange={e => moveX(+e.target.value)} /></label>
      <label>Vertical<input type="range" min={0} max={100} value={y} onChange={e => moveY(+e.target.value)} /></label>
      <div className="image-adjust-actions"><button type="button" onClick={() => select("")}>Cancelar</button><button type="button" onClick={save}>Aplicar imagem</button></div>
    </div>}
    {error && <p role="alert">{error}</p>}
  </div>;
}
