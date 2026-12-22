import { JsonLd } from "./JsonLd";
import { CATEGORIES, CATEGORY_LABEL, LEVEL_LABEL, inr } from "@/lib/format";
import { andList, plural } from "@/lib/seo";
import type { getCoverage, getFactSheet } from "@/lib/public";

type Facts = Awaited<ReturnType<typeof getFactSheet>>;
type Coverage = Awaited<ReturnType<typeof getCoverage>>;

/**
 * Visible FAQ of a state / city page, with the same text as FAQPage JSON-LD. Answers use only the live listings
 * (price range, services, phone models), so they stay true as photographers join. Renders nothing without listings.
 */
export function LocationFaq({ place, facts, cov }: { place: string; facts: Facts; cov: Coverage }) {
  if (!facts.photographers || facts.from === null || facts.to === null) return null;
  const price = facts.from === facts.to ? inr(facts.from) : `${inr(facts.from)} to ${inr(facts.to)}`;
  const faqs: { q: string; a: string }[] = [
    {
      q: `How much does a phone photographer cost in ${place}?`,
      a: `Packages in ${place} cost ${price}. The price depends on the service, the package level (${andList(facts.levels.map((l) => LEVEL_LABEL[l]))}) and what is included, such as reels, edited photos and delivery time.`,
    },
    ...(cov.services.length ? [{
      q: `Which phone photography services are available in ${place}?`,
      a: `${plural(facts.photographers, "photographer")} in ${place} offer ${andList(cov.services.map((s) => s.name.toLowerCase()))}.`,
    }] : []),
    ...(facts.models.length ? [{
      q: `Which smartphones do photographers in ${place} shoot on?`,
      a: `Photographers listed in ${place} shoot on ${andList(facts.models)}.`,
    }] : []),
    {
      q: `How do I book a photographer in ${place}?`,
      a: "Open a photographer's card or profile, compare their packages, then call or WhatsApp them directly to check dates and confirm the package.",
    },
    {
      q: "What do the levels on a photographer's card mean?",
      a: `Each photographer carries a level badge (${andList(CATEGORIES.map((c) => CATEGORY_LABEL[c]))}). Their packages come as ${andList(facts.levels.map((l) => LEVEL_LABEL[l]))}.`,
    },
  ];
  return (
    <section aria-labelledby="location-faq" className="mt-12">
      <JsonLd data={{ "@type": "FAQPage", mainEntity: faqs.map((f) => ({ "@type": "Question", name: f.q, acceptedAnswer: { "@type": "Answer", text: f.a } })) }} />
      <h2 id="location-faq" className="text-2xl font-extrabold tracking-tight">Phone photography in {place}: FAQs</h2>
      <div className="mt-4 divide-y divide-line border-y border-line">
        {faqs.map((f) => (
          <details key={f.q} className="group">
            <summary className="flex cursor-pointer list-none items-center justify-between gap-6 py-4 text-left font-bold [&::-webkit-details-marker]:hidden">
              {f.q}
              <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden className="shrink-0 transition-transform group-open:rotate-180"><path d="m6 9 6 6 6-6" /></svg>
            </summary>
            <p className="pb-5 pr-10 leading-relaxed text-muted">{f.a}</p>
          </details>
        ))}
      </div>
    </section>
  );
}
