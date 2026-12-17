import type { ReactNode } from "react";
import { getPageEdits } from "@/lib/public";

export async function StaticPage({ path, title, intro, children }: { path: string; title: string; intro?: string; children: ReactNode }) {
  const { h1, text } = await getPageEdits(path);
  return (
    <article className="container-page max-w-3xl py-10">
      <h1 className="heading-page">{h1 || title}</h1>
      {(text || intro) && <p data-under-h1 className="mt-2 text-muted">{text || intro}</p>}
      <div className="mt-8 space-y-8 leading-relaxed [&_h2]:mb-2 [&_h2]:text-lg [&_h2]:font-bold [&_p]:text-muted">{children}</div>
    </article>
  );
}
