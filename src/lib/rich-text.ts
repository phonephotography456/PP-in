/**
 * Stored format of the shared rich-text editor (blog posts, landing pages): a ProseMirror/TipTap JSON document.
 * sanitizeDoc() is the single whitelist. It runs when content is saved and again when it is rendered, so only these
 * nodes, marks and attributes ever reach a page, whatever the browser sent. Nothing is rendered as raw HTML.
 */
import { marked } from "marked";

export type RichNode = {
  type: string;
  attrs?: Record<string, unknown>;
  content?: RichNode[];
  marks?: { type: string; attrs?: Record<string, unknown> }[];
  text?: string;
};

export const EMPTY_DOC: RichNode = { type: "doc", content: [] };

const ALIGN = ["left", "center", "right", "justify"];
const BLOCK_WITH_ALIGN = new Set(["paragraph", "heading"]);
const NODES = new Set([
  "doc", "paragraph", "heading", "text", "hardBreak", "bulletList", "orderedList", "listItem", "blockquote",
  "horizontalRule", "table", "tableRow", "tableHeader", "tableCell", "figure",
]);
const MARKS = new Set(["bold", "italic", "underline", "link"]);
const MAX_DEPTH = 24;
const MAX_NODES = 20000;

/** Links: http(s), mailto, tel, or a site-relative path / #anchor. Blocks javascript:, data: and protocol-relative URLs. */
export function safeHref(v: unknown): string | null {
  if (typeof v !== "string") return null;
  const s = v.trim().slice(0, 2000);
  if ((s.startsWith("/") && !s.startsWith("//")) || s.startsWith("#")) return s;
  try {
    return ["http:", "https:", "mailto:", "tel:"].includes(new URL(s).protocol) ? s : null;
  } catch {
    return null;
  }
}

/** Images must be our own uploads (R2 public URL). Pasted third-party images are dropped. */
export function safeImageSrc(v: unknown): string | null {
  const base = process.env.R2_PUBLIC_URL?.replace(/\/+$/, "");
  return typeof v === "string" && !!base && v.startsWith(`${base}/banners/`) && /^[\w\-./:]+$/.test(v) ? v : null;
}

const text = (v: unknown, max: number) => (typeof v === "string" ? v.slice(0, max) : "");
const int = (v: unknown, min: number, max: number) => {
  const n = Math.trunc(Number(v));
  return Number.isFinite(n) && n >= min && n <= max ? n : null;
};

/** Returns a clean copy of `input` holding only whitelisted structure, or an empty doc if it is not a document. */
export function sanitizeDoc(input: unknown): RichNode {
  let count = 0;
  const walk = (n: unknown, depth: number): RichNode | null => {
    if (!n || typeof n !== "object" || depth > MAX_DEPTH || ++count > MAX_NODES) return null;
    const node = n as RichNode;
    if (!NODES.has(node.type)) return null;
    if (node.type === "text") {
      const t = text(node.text, 100000);
      if (!t) return null;
      const marks = (Array.isArray(node.marks) ? node.marks : []).flatMap((m) => {
        if (!m || !MARKS.has(m.type)) return [];
        if (m.type !== "link") return [{ type: m.type }];
        const href = safeHref(m.attrs?.href);
        return href ? [{ type: "link", attrs: { href } }] : [];
      });
      return marks.length ? { type: "text", text: t, marks } : { type: "text", text: t };
    }
    const out: RichNode = { type: node.type };
    const a = node.attrs ?? {};
    const attrs: Record<string, unknown> = {};
    if (BLOCK_WITH_ALIGN.has(node.type) && ALIGN.includes(a.textAlign as string) && a.textAlign !== "left") attrs.textAlign = a.textAlign;
    if (node.type === "heading") attrs.level = int(a.level, 1, 4) ?? 2;
    if (node.type === "orderedList") {
      const start = int(a.start, 0, 100000);
      if (start !== null && start !== 1) attrs.start = start;
    }
    if (node.type === "tableCell" || node.type === "tableHeader") {
      attrs.colspan = int(a.colspan, 1, 50) ?? 1;
      attrs.rowspan = int(a.rowspan, 1, 50) ?? 1;
    }
    if (node.type === "figure") {
      const src = safeImageSrc(a.src);
      if (!src) return null;
      Object.assign(attrs, { src, alt: text(a.alt, 300), caption: text(a.caption, 500) });
    }
    if (Object.keys(attrs).length) out.attrs = attrs;
    if (Array.isArray(node.content)) {
      const kids = node.content.map((c) => walk(c, depth + 1)).filter((c): c is RichNode => !!c);
      if (kids.length) out.content = kids;
    }
    return out;
  };
  const doc = typeof input === "string" ? safeParse(input) : input;
  const clean = doc && (doc as RichNode).type === "doc" ? walk(doc, 0) : null;
  return clean ?? EMPTY_DOC;
}

function safeParse(s: string): unknown {
  try {
    return JSON.parse(s);
  } catch {
    return null;
  }
}

/** Plain text of a document (empty check, fallback descriptions). */
export function docText(doc: RichNode): string {
  if (doc.type === "text") return doc.text ?? "";
  if (doc.type === "hardBreak") return " ";
  const inline = doc.content?.every((c) => c.type === "text" || c.type === "hardBreak");
  return (doc.content ?? []).map(docText).join(inline ? "" : " ").replace(/\s+/g, " ").trim();
}

/** True when the document shows nothing (no text and no image). */
export const docIsEmpty = (doc: RichNode) => !docText(doc) && docImages(doc).length === 0;

/** Image URLs used in a document (for storage cleanup). */
export function docImages(doc: RichNode): string[] {
  const own = doc.type === "figure" && typeof doc.attrs?.src === "string" ? [doc.attrs.src] : [];
  return own.concat(...(doc.content ?? []).map(docImages));
}

// ---------- Paste (used by the editor) ----------
const STRUCTURED_HTML = /<(h[1-6]|strong|b|em|i|u|ul|ol|li|table|a|blockquote|hr)[\s>]/i;
const MARKDOWN = /^(#{1,6}\s|\s*[-*+]\s|\s*\d+[.)]\s|>\s|\|.+\||---\s*$|\*\*\*\s*$)|\*\*[^*\n]+\*\*|__[^_\n]+__|\[[^\]\n]+\]\([^)\s]+\)/m;

/** Markdown text → HTML for insertContent. The editor schema then drops anything outside the whitelist. */
export const markdownToHtml = (md: string) => marked.parse(md, { async: false, gfm: true, breaks: false }) as string;
/** Paste decision: rich HTML wins when it carries structure; otherwise Markdown-looking plain text is converted. */
export const pasteAsMarkdown = (html: string, plain: string) => !STRUCTURED_HTML.test(html) && MARKDOWN.test(plain);
