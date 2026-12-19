import { UndoRedo } from "@tiptap/extensions";
import { useEffect, useRef } from "react";
import { EditorContent, useEditor } from "@tiptap/react";
import { Document } from "@tiptap/extension-document";
import { Paragraph } from "@tiptap/extension-paragraph";
import { Text } from "@tiptap/extension-text";
import { Bold } from "@tiptap/extension-bold";
import { Italic } from "@tiptap/extension-italic";
import { Underline } from "@tiptap/extension-underline";
import { Strike } from "@tiptap/extension-strike";
import { BulletList } from "@tiptap/extension-bullet-list";
import { OrderedList } from "@tiptap/extension-ordered-list";
import { ListItem } from "@tiptap/extension-list-item";
import type { JSONContent } from "@tiptap/core";
import { decodeRichText, encodeRichText, type RichBlock, type RichMark } from "./richText";
import "./richText.css";

const allowed = new Set(["bold", "italic", "underline", "strike"]);
function toDocument(value: string): JSONContent {
  const content: JSONContent[] = [];
  for (const block of decodeRichText(value)) {
    const paragraph: JSONContent = { type: "paragraph", content: block.runs.filter(r => r.text).map(r => ({
      type: "text", text: r.text, marks: r.marks?.map(type => ({ type })),
    })) };
    if (block.kind === "paragraph") content.push(paragraph);
    else {
      const type = block.kind === "bullet" ? "bulletList" : "orderedList";
      const item = { type: "listItem", content: [paragraph] };
      const last = content[content.length - 1];
      if (last?.type === type) last.content!.push(item);
      else content.push({ type, content: [item] });
    }
  }
  return { type: "doc", content: content.length ? content : [{ type: "paragraph" }] };
}
function fromDocument(doc: JSONContent): string {
  const blocks: RichBlock[] = [];
  function visit(node: JSONContent, kind: RichBlock["kind"] = "paragraph") {
    if (node.type === "paragraph") {
      blocks.push({ kind, runs: (node.content ?? []).filter(r => r.type === "text").map(r => ({
        text: r.text ?? "", marks: (r.marks ?? []).map(m => m.type).filter(m => allowed.has(m)) as RichMark[],
      })) });
    } else {
      const next = node.type === "bulletList" ? "bullet" : node.type === "orderedList" ? "ordered" : kind;
      node.content?.forEach(child => visit(child, next));
    }
  }
  visit(doc);
  return encodeRichText(blocks);
}
export function RichTextEditor({ value, onChange, onBlur, disabled = false, label }: {
  value: string; onChange: (value: string) => void; onBlur: () => void; disabled?: boolean; label: string;
}) {
  const callbacks = useRef({ onChange, onBlur });
  callbacks.current = { onChange, onBlur };
  const last = useRef(value);
  const editor = useEditor({
    extensions: [Document, Paragraph, Text, Bold, Italic, Underline, Strike,
      BulletList, OrderedList, ListItem, UndoRedo],
    shouldRerenderOnTransaction: true,
    content: toDocument(value),
    editable: !disabled,
    editorProps: { attributes: { "aria-label": label, role: "textbox", "aria-multiline": "true" } },
    onUpdate: ({ editor }) => {
      last.current = fromDocument(editor.getJSON());
      callbacks.current.onChange(last.current);
    },
    onBlur: () => callbacks.current.onBlur(),
  });
  useEffect(() => {
    if (editor && value !== last.current) {
      last.current = value;
      editor.commands.setContent(toDocument(value), { emitUpdate: false });
    }
  }, [editor, value]);
  useEffect(() => { editor?.setEditable(!disabled, false); }, [editor, disabled]);
  if (!editor) return null;
  const actions = [
    ["Negrito", "B", "bold", () => editor.chain().focus().toggleBold().run()],
    ["Itálico", "I", "italic", () => editor.chain().focus().toggleItalic().run()],
    ["Sublinhado", "U", "underline", () => editor.chain().focus().toggleUnderline().run()],
    ["Riscado", "S", "strike", () => editor.chain().focus().toggleStrike().run()],
    ["Marcadores", "•", "bulletList", () => editor.chain().focus().toggleBulletList().run()],
    ["Lista numerada", "1.", "orderedList", () => editor.chain().focus().toggleOrderedList().run()],
    ["Desfazer", <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M9 14 4 9l5-5M4 9h10a6 6 0 0 1 0 12h-3"/></svg>, "", () => editor.chain().focus().undo().run()],
    ["Refazer", <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="m15 14 5-5-5-5m5 5H10a6 6 0 0 0 0 12h3"/></svg>, "", () => editor.chain().focus().redo().run()],
    
  ] as const;
  return <div className="rich-text-editor nodrag nowheel" onClick={e => e.stopPropagation()} onDoubleClick={e => e.stopPropagation()} onKeyDown={e => { if ((e.ctrlKey || e.metaKey) && ["z", "y"].includes(e.key.toLowerCase())) e.stopPropagation(); }}>
    {!disabled && <div className="rich-text-toolbar" role="toolbar" aria-label="Formatação">
      {actions.map(([name, glyph, mark, action]) => <button key={name} type="button"
        title={name} aria-label={name} aria-pressed={mark ? editor.isActive(mark) : undefined}
        data-mark={mark} onMouseDown={e => e.preventDefault()} onClick={action}>{glyph}</button>)}
    </div>}
    <EditorContent editor={editor} onMouseDown={e => e.stopPropagation()} />
  </div>;
}
