import type { ReactNode } from "react";
import { getPageEdits } from "@/lib/public";
import { JsonLd } from "./JsonLd";
import { PageHero } from "./PageHero";
import { pageJsonLd } from "@/lib/jsonld";

export async function StaticPage({ path, title, intro, type, children }: { path: string; title: string; intro?: string; type?: "ContactPage"; children: ReactNode }) {
  const { h1, text, banner } = await getPageEdits(path);
  return (
    <>
      <JsonLd data={pageJsonLd({ type, name: h1 || title, description: text || intro, path })} />
      {banner && <PageHero imageUrl={banner} alt={h1 || title} title={h1 || title} text={text || intro} />}
      <article className={`container-page max-w-3xl ${banner ? "pb-10 pt-6" : "py-10"}`}>
        {!banner && <h1 className="heading-page">{h1 || title}</h1>}
        {!banner && (text || intro) && <p data-under-h1 className="mt-2 text-muted">{text || intro}</p>}
        <div className="mt-8 space-y-8 leading-relaxed [&_h2]:mb-2 [&_h2]:text-lg [&_h2]:font-bold [&_p]:text-muted">{children}</div>
      </article>
    </>
  );
}
