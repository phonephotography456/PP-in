import { JsonLd } from "./JsonLd";
import { getPageFaqs } from "@/lib/public";
import type { PageFaq } from "@/lib/page-seo";

/** Visible FAQ accordion (native <details>, no client JS) with the same text as FAQPage JSON-LD. A page carries one FAQPage only. */
export function FaqSection({ id, title, faqs }: { id: string; title: string; faqs: PageFaq[] }) {
  return (
    <section aria-labelledby={id} className="mt-12">
      <JsonLd data={{ "@type": "FAQPage", mainEntity: faqs.map((f) => ({ "@type": "Question", name: f.q, acceptedAnswer: { "@type": "Answer", text: f.a } })) }} />
      <h2 id={id} className="text-2xl font-extrabold tracking-tight">{title}</h2>
      <div className="mt-4 divide-y divide-line border-y border-line">
        {faqs.map((f) => (
          <details key={f.q} className="group">
            <summary className="flex cursor-pointer list-none items-center justify-between gap-6 py-4 text-left font-bold [&::-webkit-details-marker]:hidden">
              {f.q}
              <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden className="shrink-0 transition-transform group-open:rotate-180"><path d="m6 9 6 6 6-6" /></svg>
            </summary>
            <p className="whitespace-pre-line pb-5 pr-10 leading-relaxed text-muted">{f.a}</p>
          </details>
        ))}
      </div>
    </section>
  );
}

/** The FAQs an admin wrote for a page (Admin > Page Details). Renders nothing without any. */
export async function PageFaqs({ path }: { path: string }) {
  const faqs = await getPageFaqs(path);
  return faqs.length ? <FaqSection id="page-faq" title="Frequently asked questions" faqs={faqs} /> : null;
}
