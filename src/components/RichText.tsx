import Image from "next/image";
import { Fragment, type CSSProperties, type ReactNode } from "react";
import { ownImage } from "./Photo";
import { sanitizeDoc, type RichNode } from "@/lib/rich-text";

/**
 * Renders a stored editor document as React elements (no dangerouslySetInnerHTML). The document is sanitised again
 * here, so even a row written around the app can only produce whitelisted tags, safe links and our own images.
 */
export function RichText({ doc, className = "" }: { doc: unknown; className?: string }) {
  const clean = sanitizeDoc(doc);
  return <div className={`rich ${className}`}>{(clean.content ?? []).map(render)}</div>;
}

const align = (n: RichNode): CSSProperties | undefined => (n.attrs?.textAlign ? { textAlign: n.attrs.textAlign as CSSProperties["textAlign"] } : undefined);

function renderText(n: RichNode, key: number): ReactNode {
  let out: ReactNode = n.text;
  for (const m of n.marks ?? []) {
    if (m.type === "bold") out = <strong>{out}</strong>;
    else if (m.type === "italic") out = <em>{out}</em>;
    else if (m.type === "underline") out = <u>{out}</u>;
    else if (m.type === "link") {
      const href = m.attrs!.href as string;
      const external = /^https?:/i.test(href);
      out = <a href={href} {...(external ? { target: "_blank", rel: "noopener noreferrer" } : {})}>{out}</a>;
    }
  }
  return <Fragment key={key}>{out}</Fragment>;
}

function render(n: RichNode, key: number): ReactNode {
  const kids = (n.content ?? []).map(render);
  switch (n.type) {
    case "text": return renderText(n, key);
    case "hardBreak": return <br key={key} />;
    case "paragraph": return <p key={key} style={align(n)}>{kids}</p>;
    case "heading": {
      const H = `h${n.attrs?.level ?? 2}` as "h1" | "h2" | "h3" | "h4";
      return <H key={key} style={align(n)}>{kids}</H>;
    }
    case "bulletList": return <ul key={key}>{kids}</ul>;
    case "orderedList": return <ol key={key} start={n.attrs?.start as number | undefined}>{kids}</ol>;
    case "listItem": return <li key={key}>{kids}</li>;
    case "blockquote": return <blockquote key={key}>{kids}</blockquote>;
    case "horizontalRule": return <hr key={key} />;
    case "table": return <div key={key} className="rich-table"><table><tbody>{kids}</tbody></table></div>;
    case "tableRow": return <tr key={key}>{kids}</tr>;
    case "tableHeader":
    case "tableCell": {
      const Cell = n.type === "tableHeader" ? "th" : "td";
      const { colspan, rowspan } = n.attrs as { colspan: number; rowspan: number };
      return <Cell key={key} colSpan={colspan > 1 ? colspan : undefined} rowSpan={rowspan > 1 ? rowspan : undefined}>{kids}</Cell>;
    }
    case "figure": {
      const { src, alt, caption } = n.attrs as { src: string; alt: string; caption: string };
      return (
        <figure key={key}>
          {/* Own uploads go through the image optimizer at article width; the real aspect ratio is kept (height: auto). */}
          <Image src={src} alt={alt} width={1200} height={800} sizes="(min-width:768px) 768px, 100vw" unoptimized={!ownImage(src)} style={{ width: "100%", height: "auto" }} />
          {caption && <figcaption>{caption}</figcaption>}
        </figure>
      );
    }
    default: return null;
  }
}
