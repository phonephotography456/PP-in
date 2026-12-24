import { LEVEL_LABEL } from "./format";
import { shareImage } from "./seo";
import { CONTACT, SITE_NAME, canonicalUrl } from "./site";
import type { getProfile, getProfileService } from "./public";

// Structured data built only from public, visible page data. Nothing is invented: absent values are omitted
// (no address, telephone, logo, price or rating unless it exists and is shown on the page).
type Profile = NonNullable<Awaited<ReturnType<typeof getProfile>>>;

/** The city, plus the locality when the photographer set one (the page shows both). */
const areaServed = (p: Pick<Profile, "city" | "area">) => {
  const places = [p.city ? { "@type": "City", name: p.city } : null, p.area ? { "@type": "Place", name: p.area } : null].filter((x) => x !== null);
  return places.length > 1 ? places : places[0];
};
type ServiceData = NonNullable<Awaited<ReturnType<typeof getProfileService>>>;

const strip = <T extends Record<string, unknown>>(o: T) => Object.fromEntries(Object.entries(o).filter(([, v]) => v !== undefined && v !== null && !(Array.isArray(v) && !v.length))) as T;
const businessId = (slug: string) => `${canonicalUrl(`/phone-photographers/p/${slug}`)}#business`;

const ORG_ID = `${canonicalUrl("/")}#organization`;
/** Real profile links only: the footer defaults (bare https://instagram.com etc.) are not this brand's profiles. */
const profileLinks = (links: { url: string }[]) => links.map((l) => l.url).filter((u) => /^https:\/\//i.test(u) && new URL(u).pathname.length > 1);

/** Site identity for search engines and LLMs: the logo, social profiles and contact details the site itself shows. */
export const homeJsonLd = (b: { logoUrl: string | null; social: { url: string }[] }) => {
  const logo = shareImage(b.logoUrl);
  const contactPoint = CONTACT.email || CONTACT.phone
    ? strip({ "@type": "ContactPoint", contactType: "customer support", email: CONTACT.email ?? undefined, telephone: CONTACT.phone ?? undefined, areaServed: "IN" })
    : undefined;
  return {
    "@graph": [
      { "@type": "WebSite", "@id": `${canonicalUrl("/")}#website`, name: SITE_NAME, url: canonicalUrl("/"), inLanguage: "en-IN", publisher: { "@id": ORG_ID } },
      strip({
        "@type": "Organization", "@id": ORG_ID, name: SITE_NAME, url: canonicalUrl("/"),
        description: "Directory of smartphone photographers across India: compare packages, prices and reviews, then contact photographers directly.",
        logo: logo ? { "@type": "ImageObject", url: logo } : undefined,
        sameAs: profileLinks(b.social), contactPoint, areaServed: { "@type": "Country", name: "India" },
      }),
    ],
  };
};

type ReviewItem = { rating: number; title: string | null; text: string | null; name: string | null; date: Date | string };
type Rating = { count: number; average: number | null; /** The approved reviews the page shows, newest first. */ items?: ReviewItem[] };
const aggregateRating = (r: Rating | undefined) =>
  r && r.count > 0 && r.average !== null ? { "@type": "AggregateRating", ratingValue: Number(r.average.toFixed(1)), reviewCount: r.count, bestRating: 5, worstRating: 1 } : undefined;

const rupees = (n: number) => `₹${n.toLocaleString("en-IN")}`;
/** Reviewer's first name only (the page shows the full name; the markup does not need it). "Customer" is what the page shows without a name. */
const firstName = (name: string | null) => name?.trim().split(/\s+/)[0] || "Customer";
/** One approved review. Nested in the business's `review`, which is what ties it to that LocalBusiness. No verified flag exists, so none is claimed. */
const reviewJsonLd = (r: ReviewItem) => strip({
  "@type": "Review",
  author: { "@type": "Person", name: firstName(r.name) },
  datePublished: new Date(r.date).toISOString().slice(0, 10),
  name: r.title?.trim() || undefined,
  reviewBody: r.text?.trim() || undefined,
  reviewRating: { "@type": "Rating", ratingValue: r.rating, bestRating: 5, worstRating: 1 },
});
const serviceId = (slug: string, serviceSlug: string) => `${canonicalUrl(`/phone-photographers/p/${slug}`)}?service=${serviceSlug}#service`;

/** `rating`: the approved reviews the page shows. Google shows review stars for a LocalBusiness (not for a Service). */
export function profileJsonLd(p: Profile, rating?: Rating) {
  return strip({
    "@type": "LocalBusiness",
    "@id": businessId(p.slug),
    name: p.name,
    url: canonicalUrl(`/phone-photographers/p/${p.slug}`),
    description: p.about,
    image: shareImage(p.banner, p.profilePhoto, p.logo),
    areaServed: areaServed(p),
    // Only the city and state shown on the page. No street address or phone is published.
    address: p.city || p.state ? strip({ "@type": "PostalAddress", addressLocality: p.city, addressRegion: p.state, addressCountry: "IN" }) : undefined,
    sameAs: [p.instagram, p.youtube, p.website].filter((u): u is string => !!u && /^https:\/\//i.test(u)),
    aggregateRating: aggregateRating(rating),
    review: aggregateRating(rating) && rating?.items?.length ? rating.items.map(reviewJsonLd) : undefined,
    // Only what the page itself lists: the services that have a published package, their real package prices, and the phones shown in the header.
    knowsAbout: [...new Set(p.services.map((s) => s.name))],
    priceRange: p.services.length ? (() => {
      const low = Math.min(...p.services.map((s) => s.from)), high = Math.max(...p.services.map((s) => s.to));
      return low === high ? rupees(low) : `${rupees(low)}–${rupees(high)}`;
    })() : undefined,
    makesOffer: p.services.map((s) => ({
      "@type": "Offer",
      itemOffered: { "@type": "Service", "@id": serviceId(p.slug, s.slug), name: `${s.name} by ${p.name}`, serviceType: s.name },
      priceSpecification: { "@type": "PriceSpecification", minPrice: s.from, maxPrice: s.to, priceCurrency: "INR" },
    })),
    additionalProperty: p.models.length ? [{ "@type": "PropertyValue", name: "Smartphones used", value: p.models.map((m) => `${m.brand} ${m.model}`).join(", ") }] : undefined,
  });
}

export function serviceJsonLd(p: Profile, data: ServiceData) {
  const s = data.service;
  const url = `${canonicalUrl(`/phone-photographers/p/${p.slug}`)}?service=${s.slug}`; // one page per photographer; ?service= selects the service
  return strip({
    "@type": "Service",
    "@id": serviceId(p.slug, s.slug),
    name: `${s.name} by ${p.name}`,
    serviceType: s.name,
    description: s.description,
    url,
    image: shareImage(data.packages.flatMap((k) => k.images.map((i) => i.url))[0], data.portfolio[0]?.url, p.banner, p.profilePhoto, p.logo),
    provider: strip({ "@type": "LocalBusiness", "@id": businessId(p.slug), name: p.name, url: canonicalUrl(`/phone-photographers/p/${p.slug}`) }),
    areaServed: areaServed(p),
    offers: data.packages.map((k) => strip({
      "@type": "Offer", name: k.name === LEVEL_LABEL[k.level] ? k.name : `${LEVEL_LABEL[k.level]} – ${k.name}`, price: k.offerPrice, priceCurrency: "INR", url,
      deliveryLeadTime: k.facts.deliveryDays === null ? undefined : { "@type": "QuantitativeValue", value: k.facts.deliveryDays, unitCode: "DAY", unitText: "days" },
      itemOffered: strip({
        "@type": "Service", name: `${s.name} – ${LEVEL_LABEL[k.level]}`,
        additionalProperty: [
          k.facts.reels === null ? undefined : { "@type": "PropertyValue", name: "Number of reels", value: k.facts.reels },
          k.facts.editedPhotos === null ? undefined : { "@type": "PropertyValue", name: "Number of edited photos", value: k.facts.editedPhotos },
          k.facts.deliveryDays === null ? undefined : { "@type": "PropertyValue", name: "Delivery time (days)", value: k.facts.deliveryDays, unitCode: "DAY" },
        ].filter(Boolean),
      }),
    })),
  });
}

type Post = { title: string; slug: string; excerpt: string | null; featuredImageUrl: string | null; publishedAt: Date | null; updatedAt: Date };
type Credit = { name: string; role: string; bio: string | null; social: { url: string }[] } | null;
const person = (m: NonNullable<Credit>) => strip({ "@type": "Person", name: m.name, jobTitle: m.role === "moderator" ? "Moderator" : "Editor", description: m.bio ?? undefined, sameAs: m.social.map((s) => s.url) });

/** Article markup: the credited author and reviewer, exactly as the page shows them. */
export function blogPostJsonLd(post: Post, author: Credit, reviewer: Credit) {
  const url = canonicalUrl(`/blog/${post.slug}`);
  return strip({
    "@type": "Article",
    headline: post.title,
    description: post.excerpt ?? undefined,
    url,
    mainEntityOfPage: url,
    image: post.featuredImageUrl ?? undefined,
    datePublished: post.publishedAt?.toISOString(),
    dateModified: post.updatedAt.toISOString(),
    author: author ? person(author) : undefined,
    reviewedBy: reviewer ? person(reviewer) : undefined,
    publisher: { "@type": "Organization", "@id": ORG_ID, name: SITE_NAME, url: canonicalUrl("/") },
  });
}

/** A service in one place (state or city), priced from the published packages the page lists. Same numbers as the Quick facts card. */
export const placeServiceJsonLd = (a: { name: string; serviceType: string; path: string; city?: string; state?: string; from: number | null; to: number | null; packages: number }) => strip({
  "@type": "Service",
  name: a.name,
  serviceType: a.serviceType,
  url: canonicalUrl(a.path),
  areaServed: a.city ? { "@type": "City", name: a.city, addressRegion: a.state, addressCountry: "IN" } : a.state ? { "@type": "AdministrativeArea", name: a.state, addressCountry: "IN" } : { "@type": "Country", name: "India" },
  offers: a.from !== null && a.to !== null && a.packages > 0 ? { "@type": "AggregateOffer", priceCurrency: "INR", lowPrice: a.from, highPrice: a.to, offerCount: a.packages } : undefined,
});

/** The page itself, as part of the site: WebPage / AboutPage / ContactPage / CollectionPage with its visible title and description. */
export const pageNode = (a: { type?: "WebPage" | "AboutPage" | "ContactPage" | "CollectionPage"; name: string; description?: string; path: string }) => strip({
  "@type": a.type ?? "WebPage",
  "@id": `${canonicalUrl(a.path)}#webpage`,
  url: canonicalUrl(a.path),
  name: a.name,
  description: a.description,
  inLanguage: "en-IN",
  isPartOf: { "@type": "WebSite", "@id": `${canonicalUrl("/")}#website`, name: SITE_NAME, url: canonicalUrl("/") },
});

/** pageNode plus a Home > page breadcrumb: for pages that sit directly under the home page. */
export const pageJsonLd = (a: Parameters<typeof pageNode>[0]) => ({
  "@graph": [pageNode(a), breadcrumbJsonLd([{ name: "Home", path: "/" }, { name: a.name, path: a.path }])],
});

/** Mirrors the visible breadcrumb trail. Each crumb is { name, path }; the last one is the current page. */
type ListedPhotographer = { slug: string; name: string; city: string | null; state: string | null; priceFrom: number | null; priceTo: number | null; rating: { average: number; count: number } | null };
/** A photographer inside a listing's ItemList: the name, URL, price and rating the card shows. No @id: the profile page describes the same business on its own terms (its rating covers one service). */
export const listItemJsonLd = (p: ListedPhotographer) => strip({
  "@type": "LocalBusiness",
  name: p.name,
  url: canonicalUrl(`/phone-photographers/p/${p.slug}`),
  address: p.city || p.state ? strip({ "@type": "PostalAddress", addressLocality: p.city ?? undefined, addressRegion: p.state ?? undefined, addressCountry: "IN" }) : undefined,
  priceRange: p.priceFrom === null ? undefined : p.priceTo === null || p.priceTo === p.priceFrom ? rupees(p.priceFrom) : `${rupees(p.priceFrom)}–${rupees(p.priceTo)}`,
  makesOffer: p.priceFrom === null ? undefined : { "@type": "AggregateOffer", priceCurrency: "INR", lowPrice: p.priceFrom, highPrice: p.priceTo ?? p.priceFrom },
  aggregateRating: aggregateRating(p.rating ?? undefined),
});

export const breadcrumbJsonLd = (crumbs: { name: string; path: string }[]) => ({
  "@type": "BreadcrumbList",
  itemListElement: crumbs.map((c, i) => ({ "@type": "ListItem", position: i + 1, name: c.name, item: canonicalUrl(c.path) })),
});
