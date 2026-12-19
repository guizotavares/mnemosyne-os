import "./richText.css";
import { Fragment, type ReactNode } from "react";
import { decodeRichText, type RichRun } from "./richText";

function run(r: RichRun): ReactNode {
  let node: ReactNode = r.text;
  for (const mark of r.marks ?? []) {
    if (mark === "bold") node = <strong>{node}</strong>;
    if (mark === "italic") node = <em>{node}</em>;
    if (mark === "underline") node = <u>{node}</u>;
    if (mark === "strike") node = <s>{node}</s>;
  }
  return node;
}
export function RichTextView({ value }: { value: string }) {
  const blocks = decodeRichText(value);
  const nodes: ReactNode[] = [];
  const runs = (i: number) => blocks[i].runs.map((r, j) => <Fragment key={j}>{run(r)}</Fragment>);
  for (let i = 0; i < blocks.length;) {
    const start = i;
    const kind = blocks[i].kind;
    if (kind === "paragraph") {
      nodes.push(<p key={i}>{runs(i)}</p>);
      i++;
    } else {
      const items: ReactNode[] = [];
      while (i < blocks.length && blocks[i].kind === kind) {
        items.push(<li key={i}>{runs(i)}</li>);
        i++;
      }
      nodes.push(kind === "bullet" ? <ul key={start}>{items}</ul> : <ol key={start}>{items}</ol>);
    }
  }
  return <div className="rich-text-view">{nodes}</div>;
}
