export const campaign = () =>
  encodeURIComponent(window.MNEMOSYNE_CONFIG?.url ?? location.origin);
export const tabId = crypto.randomUUID();
export function read<T>(key: string, fallback: T): T {
  try {
    const raw = localStorage.getItem(key);
    return raw === null ? fallback : JSON.parse(raw);
  } catch {
    return fallback;
  }
}
export function persist(key: string, value: unknown) {
  try {
    if (value === undefined) localStorage.removeItem(key);
    else localStorage.setItem(key, JSON.stringify(value));
    return true;
  } catch {
    return false;
  }
}
export function download(name: string, data: unknown) {
  const a = document.createElement("a");
  a.download = name;
  a.href = URL.createObjectURL(
    new Blob(
      [typeof data === "string" ? data : JSON.stringify(data, null, 2)],
      { type: "application/json" },
    ),
  );
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 2000);
}
