import { FaqSection } from "./FaqSection";
import { CATEGORIES, CATEGORY_LABEL, LEVEL_LABEL, inr } from "@/lib/format";
import { andList, plural } from "@/lib/seo";
import type { PageFaq } from "@/lib/page-seo";
import type { getCoverage, getFactSheet } from "@/lib/public";

type Facts = Awaited<ReturnType<typeof getFactSheet>>;
type Coverage = Awaited<ReturnType<typeof getCoverage>>;

/**
 * Visible FAQ of a state / city page, with the same text as FAQPage JSON-LD. Answers use only the live listings
 * (price range, services, phone models), so they stay true as photographers join. Without listings only the admin FAQs show.
 */
export function LocationFaq({ place, facts, cov, extra = [] }: { place: string; facts: Facts; cov: Coverage; /** Admin FAQs of the page: one list and one FAQPage with the generated ones. */ extra?: PageFaq[] }) {
  if (!facts.photographers || facts.from === null || facts.to === null) return extra.length ? <FaqSection id="page-faq" title="Frequently asked questions" faqs={extra} /> : null;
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
  return <FaqSection id="location-faq" title={`Phone photography in ${place}: FAQs`} faqs={[...faqs, ...extra]} />;
}
