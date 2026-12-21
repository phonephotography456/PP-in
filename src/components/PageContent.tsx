import type { ReactNode } from "react";
import { getPageContent } from "@/lib/public";
import { ArticleClamp } from "./ArticleClamp";
import { RichText } from "./RichText";

/**
 * Admin article of a page. `aside` (the Quick Facts card) floats top-right of the article on wide screens; on phones it
 * comes first. The article is collapsed behind a "Read more" button (see ArticleClamp). Without an article the card
 * takes the full width on its own.
 */
export async function PageContent({ path, aside }: { path: string; aside?: ReactNode }) {
  const doc = await getPageContent(path);
  // Light full-width rule marks where the page's own content starts.
  if (!doc) return aside && <div data-wide className="group mt-12 border-t border-line pt-10 empty:hidden">{aside}</div>;
  return (
    <div className="mt-12 border-t border-line pt-10 lg:pt-12">
      <ArticleClamp aside={aside}>
        <RichText doc={doc} />
      </ArticleClamp>
    </div>
  );
}
