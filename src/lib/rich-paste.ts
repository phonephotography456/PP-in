// Paste helpers for the rich-text editor. Kept apart from lib/rich-text.ts so that `marked` stays out of server
// rendering paths and the server sanitiser stays out of the browser bundle.
import { marked } from "marked";

const STRUCTURED_HTML = /<(h[1-6]|strong|b|em|i|u|ul|ol|li|table|a|blockquote|hr)[\s>]/i;
const MARKDOWN = /^(#{1,6}\s|\s*[-*+]\s|\s*\d+[.)]\s|>\s|\|.+\||---\s*$|\*\*\*\s*$)|\*\*[^*\n]+\*\*|__[^_\n]+__|\[[^\]\n]+\]\([^)\s]+\)/m;

/** Markdown text → HTML for insertContent. The editor schema then drops anything outside the whitelist. */
export const markdownToHtml = (md: string) => marked.parse(md, { async: false, gfm: true, breaks: false }) as string;
/** Paste decision: rich HTML wins when it carries structure; otherwise Markdown-looking plain text is converted. */
export const pasteAsMarkdown = (html: string, plain: string) => !STRUCTURED_HTML.test(html) && MARKDOWN.test(plain);
