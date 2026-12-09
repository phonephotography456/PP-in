"use client";
import { useEffect, useState, type ComponentProps } from "react";
import type { RichTextEditor } from "./RichTextEditor";

/**
 * Loads the editor (Tiptap + ProseMirror) in its own chunk after the form is on screen. Until it arrives, the hidden
 * input carries the stored document, so saving the form early (or after a failed load) never wipes the content.
 */
export function LazyRichTextEditor(props: ComponentProps<typeof RichTextEditor>) {
  const [Editor, setEditor] = useState<typeof RichTextEditor | null>(null);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    import("./RichTextEditor").then((m) => setEditor(() => m.RichTextEditor), () => setFailed(true));
  }, []);
  if (Editor) return <Editor {...props} />;
  return (
    <div className="min-h-80 rounded-xl border border-line bg-canvas px-4 py-3">
      <input type="hidden" name={props.name} value={JSON.stringify(props.defaultValue)} />
      <p role={failed ? "alert" : "status"} className="text-sm text-muted">
        {failed ? "The editor could not load. Reload the page to edit the content." : "Loading editor…"}
      </p>
    </div>
  );
}
