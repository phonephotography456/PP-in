"use client";
import { useEffect, useMemo, useRef, useState } from "react";
import { EditorContent, Node, useEditor, type Editor } from "@tiptap/react";
import StarterKit from "@tiptap/starter-kit";
import { TableKit } from "@tiptap/extension-table";
import TextAlign from "@tiptap/extension-text-align";
import { markdownToHtml, pasteAsMarkdown } from "@/lib/rich-paste";
import { IMAGE_TYPES } from "./ImageUpload";
import { uploadAdminImage } from "./AdminForm";

/**
 * The one rich-text editor (blog posts and landing pages). Submits the document as JSON in a hidden input `name`;
 * the server sanitises it (lib/rich-text.ts) before storing, and again before rendering.
 *
 * Paste: rich HTML (e.g. copied from ChatGPT, Google Docs, a web page) is parsed into the editor's own schema, which
 * keeps headings, lists, bold/italic/underline, links, tables and quotes and drops everything else (scripts, styles,
 * event handlers, unknown tags). Plain text that looks like Markdown (ChatGPT's copy button) is converted first.
 */

/** Image with optional caption. Only our own uploads (imageBase) are accepted, also when pasted. */
const figure = (imageBase: string) => {
  const own = (src: string | null) => !!src && !!imageBase && src.startsWith(`${imageBase}/`);
  return Node.create({
    name: "figure",
    group: "block",
    atom: true,
    draggable: true,
    addAttributes: () => ({ src: { default: null }, alt: { default: "" }, caption: { default: "" } }),
    parseHTML: () => [
      {
        tag: "figure",
        getAttrs: (el) => {
          const img = el.querySelector("img");
          const src = img?.getAttribute("src") ?? null;
          return own(src) ? { src, alt: img?.getAttribute("alt") ?? "", caption: el.querySelector("figcaption")?.textContent ?? "" } : false;
        },
      },
      { tag: "img[src]", getAttrs: (el) => (own(el.getAttribute("src")) ? { src: el.getAttribute("src"), alt: el.getAttribute("alt") ?? "" } : false) },
    ],
    renderHTML: ({ node }) => [
      "figure", {},
      ["img", { src: node.attrs.src, alt: node.attrs.alt }],
      ...(node.attrs.caption ? [["figcaption", {}, node.attrs.caption]] : []),
    ],
  });
};

export function RichTextEditor({ name, defaultValue, imageBase }: { name: string; defaultValue: unknown; imageBase: string }) {
  const [json, setJson] = useState(() => JSON.stringify(defaultValue));
  const editorRef = useRef<Editor | null>(null);
  const extensions = useMemo(() => [
    StarterKit.configure({
      heading: { levels: [1, 2, 3, 4] },
      code: false,
      codeBlock: false,
      strike: false,
      link: { openOnClick: false, autolink: true, defaultProtocol: "https", HTMLAttributes: { rel: "noopener noreferrer", target: null } },
    }),
    TextAlign.configure({ types: ["heading", "paragraph"] }),
    TableKit.configure({ table: { resizable: false } }),
    figure(imageBase),
  ], [imageBase]);

  const editor = useEditor({
    extensions,
    content: defaultValue as object,
    immediatelyRender: false,
    shouldRerenderOnTransaction: true,
    editorProps: {
      attributes: { class: "rich min-h-80 px-4 py-3 outline-none", "aria-label": "Content", role: "textbox", "aria-multiline": "true" },
      handlePaste: (_view, event) => {
        const html = event.clipboardData?.getData("text/html") ?? "";
        const plain = event.clipboardData?.getData("text/plain") ?? "";
        if (!plain || !pasteAsMarkdown(html, plain)) return false; // default: ProseMirror parses the HTML / text
        event.preventDefault();
        editorRef.current?.chain().focus().insertContent(markdownToHtml(plain)).run();
        return true;
      },
    },
    onUpdate: ({ editor: e }) => setJson(JSON.stringify(e.getJSON())),
  });
  useEffect(() => { editorRef.current = editor; }, [editor]);

  return (
    <div className="rounded-xl border border-line bg-canvas focus-within:border-ink">
      <input type="hidden" name={name} value={json} />
      {editor && <Toolbar editor={editor} />}
      <EditorContent editor={editor} />
      <p className="border-t border-line px-4 py-2 text-xs text-muted">
        Paste from ChatGPT or any document: headings, lists, links, bold/italic and tables are kept. Markdown is converted. Images must be uploaded here.
      </p>
    </div>
  );
}

function Btn({ on, label, title, onClick, disabled }: { on?: boolean; label: string; title: string; onClick: () => void; disabled?: boolean }) {
  return (
    <button type="button" title={title} aria-label={title} aria-pressed={on} disabled={disabled} onMouseDown={(e) => e.preventDefault()} onClick={onClick}
      className={`min-w-8 rounded-md border px-2 py-1 text-xs font-semibold disabled:opacity-40 ${on ? "border-ink bg-ink text-on-brand" : "border-line bg-canvas hover:border-ink"}`}>
      {label}
    </button>
  );
}

const Sep = () => <span className="mx-1 h-5 w-px bg-line" aria-hidden />;

function Toolbar({ editor }: { editor: Editor }) {
  const file = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const c = () => editor.chain().focus();
  const block = editor.isActive("heading") ? `h${editor.getAttributes("heading").level}` : "p";
  const inTable = editor.isActive("table");
  const onFigure = editor.isActive("figure");

  function setBlock(v: string) {
    if (v === "p") c().setParagraph().run();
    else c().setHeading({ level: Number(v.slice(1)) as 1 | 2 | 3 | 4 }).run();
  }

  function link() {
    const prev = editor.getAttributes("link").href as string | undefined;
    const href = window.prompt("Link URL (https://…, /page, mailto:…). Leave empty to remove.", prev ?? "https://");
    if (href === null) return;
    if (!href.trim()) return void c().extendMarkRange("link").unsetLink().run();
    c().extendMarkRange("link").setLink({ href: href.trim() }).run();
  }

  async function image(f: File) {
    setBusy(true);
    setError("");
    const r = await uploadAdminImage(f);
    setBusy(false);
    if (!r.url) return setError(r.error ?? "Upload failed.");
    const alt = window.prompt("Describe the image (alt text, for accessibility and SEO):", "") ?? "";
    const caption = window.prompt("Caption (optional):", "") ?? "";
    c().insertContent({ type: "figure", attrs: { src: r.url, alt, caption } }).run();
  }

  function editFigure(attr: "alt" | "caption") {
    const cur = (editor.getAttributes("figure")[attr] as string) ?? "";
    const v = window.prompt(attr === "alt" ? "Alt text:" : "Caption:", cur);
    if (v !== null) c().updateAttributes("figure", { [attr]: v }).run();
  }

  return (
    <div className="sticky top-0 z-10 rounded-t-xl border-b border-line bg-canvas p-2">
      <div className="flex flex-wrap items-center gap-1">
        <select aria-label="Text style" value={block} onChange={(e) => setBlock(e.target.value)} className="rounded-md border border-line bg-canvas px-2 py-1 text-xs font-semibold">
          <option value="p">Paragraph</option>
          <option value="h1">Heading 1</option>
          <option value="h2">Heading 2</option>
          <option value="h3">Heading 3</option>
          <option value="h4">Heading 4</option>
        </select>
        <Sep />
        <Btn label="B" title="Bold" on={editor.isActive("bold")} onClick={() => c().toggleBold().run()} />
        <Btn label="I" title="Italic" on={editor.isActive("italic")} onClick={() => c().toggleItalic().run()} />
        <Btn label="U" title="Underline" on={editor.isActive("underline")} onClick={() => c().toggleUnderline().run()} />
        <Btn label="Link" title="Link" on={editor.isActive("link")} onClick={link} />
        <Sep />
        <Btn label="• List" title="Bullet list" on={editor.isActive("bulletList")} onClick={() => c().toggleBulletList().run()} />
        <Btn label="1. List" title="Numbered list" on={editor.isActive("orderedList")} onClick={() => c().toggleOrderedList().run()} />
        <Btn label="❝" title="Blockquote" on={editor.isActive("blockquote")} onClick={() => c().toggleBlockquote().run()} />
        <Btn label="―" title="Horizontal separator" onClick={() => c().setHorizontalRule().run()} />
        <Sep />
        {(["left", "center", "right", "justify"] as const).map((a) => (
          <Btn key={a} label={a === "justify" ? "≡" : a[0].toUpperCase()} title={`Align ${a}`} on={editor.isActive({ textAlign: a })} onClick={() => c().setTextAlign(a).run()} />
        ))}
        <Sep />
        <Btn label={busy ? "Uploading…" : "Image"} title="Insert image" disabled={busy} onClick={() => file.current?.click()} />
        <input ref={file} type="file" accept={IMAGE_TYPES.join(",")} className="sr-only" tabIndex={-1}
          onChange={(e) => { const f = e.target.files?.[0]; if (f) void image(f); e.target.value = ""; }} />
        <Btn label="Table" title="Insert table" onClick={() => c().insertTable({ rows: 3, cols: 3, withHeaderRow: true }).run()} />
        <Sep />
        <Btn label="↶" title="Undo" disabled={!editor.can().undo()} onClick={() => c().undo().run()} />
        <Btn label="↷" title="Redo" disabled={!editor.can().redo()} onClick={() => c().redo().run()} />
      </div>
      {(inTable || onFigure) && (
        <div className="mt-2 flex flex-wrap items-center gap-1 border-t border-line pt-2">
          {inTable && <>
            <span className="mr-1 text-xs text-muted">Table:</span>
            <Btn label="+ Row" title="Add row below" onClick={() => c().addRowAfter().run()} />
            <Btn label="+ Column" title="Add column right" onClick={() => c().addColumnAfter().run()} />
            <Btn label="− Row" title="Delete row" onClick={() => c().deleteRow().run()} />
            <Btn label="− Column" title="Delete column" onClick={() => c().deleteColumn().run()} />
            <Btn label="Header row" title="Toggle header row" onClick={() => c().toggleHeaderRow().run()} />
            <Btn label="Delete table" title="Delete table" onClick={() => c().deleteTable().run()} />
          </>}
          {onFigure && <>
            <span className="mr-1 text-xs text-muted">Image:</span>
            <Btn label="Caption" title="Edit caption" onClick={() => editFigure("caption")} />
            <Btn label="Alt text" title="Edit alt text" onClick={() => editFigure("alt")} />
            <Btn label="Remove" title="Remove image" onClick={() => c().deleteSelection().run()} />
          </>}
        </div>
      )}
      {error && <p role="alert" className="mt-1 text-xs font-semibold text-danger-strong">{error}</p>}
    </div>
  );
}
