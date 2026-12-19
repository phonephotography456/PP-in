import type { ReactNode } from "react";
import { getPageContent } from "@/lib/public";
import { RichText } from "./RichText";

/**
 * Admin article of a page. `aside` (the Quick Facts card) floats top-right of the article on wide screens, so the
 * text runs full width below it; on phones it comes first. Without an article it takes the full width on its own.
 */
export async function PageContent({ path, aside }: { path: string; aside?: ReactNode }) {
  const doc = await getPageContent(path);
  // Light full-width rule marks where the page's own content starts.
  if (!doc) return aside && <div data-wide className="group mt-12 border-t border-line pt-10 empty:hidden">{aside}</div>;
  return (
    <div className="flow-root mt-12 border-t border-line pt-10 lg:pt-12">
      {aside && <div className="mb-8 empty:hidden lg:float-right lg:mb-6 lg:ml-12 lg:w-[380px]">{aside}</div>}
      <RichText doc={doc} />
    </div>
  );
}
