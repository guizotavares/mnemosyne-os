// Plain strings remain valid legacy descriptions. Rich text uses a versioned
// envelope so existing punctuation and HTML-like text retain their meaning.
export const richPrefix = "mn-rich:v1:";
export type RichMark = "bold" | "italic" | "underline" | "strike";
export type RichRun = { text: string; marks?: RichMark[] };
export type RichBlock = { kind: "paragraph" | "bullet" | "ordered"; runs: RichRun[] };
const marks = new Set<RichMark>(["bold", "italic", "underline", "strike"]);
export function decodeRichText(value: string): RichBlock[] {
  if (value.startsWith(richPrefix)) {
    try {
      const parsed: unknown = JSON.parse(value.slice(richPrefix.length));
      if (Array.isArray(parsed) && parsed.length && parsed.every(b =>
        b && ["paragraph", "bullet", "ordered"].includes(b.kind) &&
        Array.isArray(b.runs) && b.runs.every((r: RichRun) =>
          r && typeof r.text === "string" && (r.marks === undefined ||
            (Array.isArray(r.marks) && r.marks.every(m => marks.has(m))))))) {
        return parsed.map(b => ({ kind: b.kind, runs: b.runs.map((r: RichRun) =>
          ({ text: r.text, marks: r.marks ? [...new Set(r.marks)] : [] })) }));
      }
    } catch { /* Invalid envelopes are displayed as literal text. */ }
  }
  return value.split("\n").map(text => ({ kind: "paragraph", runs: [{ text }] }));
}
export function encodeRichText(blocks: RichBlock[]): string {
  if (!blocks.length) return "";
  if (blocks.every(b => b.kind === "paragraph" && b.runs.every(r => !r.marks?.length))) {
    const plain = blocks.map(b => b.runs.map(r => r.text).join("")).join("\n");
    if (!plain.startsWith(richPrefix)) return plain;
  }
  return richPrefix + JSON.stringify(blocks);
}
export function plainRichText(value: string): string {
  return decodeRichText(value).map(b => b.runs.map(r => r.text).join("")).join("\n");
}
