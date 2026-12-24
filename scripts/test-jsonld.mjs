// Structured-data unit tests (no database, no server): profile reviews, LocalBusiness enrichment and listing items.
// Needs a TypeScript runner for the imports:   npx tsx scripts/test-jsonld.mjs
import { listItemJsonLd, profileJsonLd, serviceJsonLd } from "../src/lib/jsonld.ts";

let failed = 0;
const check = (name, ok, extra = "") => { console.log(`${ok ? "PASS" : "FAIL"}  ${name}${ok ? "" : extra ? "  -> " + extra : ""}`); if (!ok) failed++; };
const PHONE = "+91 98765 43210", WHATSAPP = "919876501234";

const profile = (over = {}) => ({
  id: "p1", slug: "studio-a", name: "Studio A", about: "Reels and weddings", profilePhoto: null, logo: null, banner: null,
  phone: PHONE, whatsapp: WHATSAPP, instagram: "https://instagram.com/studioa", youtube: null, website: null,
  city: "Bangalore", state: "Karnataka", stateSlug: "karnataka", citySlug: "bangalore", category: "new", area: "Indiranagar",
  models: [{ brand: "Apple", model: "iPhone 17 Pro" }, { brand: "Samsung", model: "Galaxy S25" }],
  services: [{ slug: "reels-shoot", name: "Reels Shoot", from: 1999, to: 5999 }, { slug: "wedding-photography", name: "Wedding Photography", from: 9999, to: 24999 }],
  ...over,
});
const review = (i, over = {}) => ({ rating: 5 - (i % 2), title: i === 0 ? "Great work" : null, text: i === 1 ? null : `Review text ${i}`, name: ["Priya Sharma", "Rahul", null][i % 3], date: new Date(Date.UTC(2026, 10, 10 + i)), ...over });
const reviews = (n) => ({ count: n, average: n ? 4.5 : null, items: Array.from({ length: n }, (_, i) => review(i)) });
const dump = (o) => JSON.stringify(o);

// ---------- 1. Reviews ----------
const none = profileJsonLd(profile(), reviews(0));
check("no reviews: no AggregateRating and no review array", !("aggregateRating" in none) && !("review" in none));
check("no rating argument: no review array", !("review" in profileJsonLd(profile())));
const three = profileJsonLd(profile(), reviews(3));
check("3 approved reviews: AggregateRating kept", three.aggregateRating?.reviewCount === 3 && three.aggregateRating?.ratingValue === 4.5);
check("3 approved reviews: 3 Review objects", Array.isArray(three.review) && three.review.length === 3 && three.review.every((r) => r["@type"] === "Review"));
const [r0, r1, r2] = three.review;
check("review: first name only (\"Priya Sharma\" -> \"Priya\")", r0.author.name === "Priya" && r1.author.name === "Rahul");
check("review: page wording for a missing name (\"Customer\")", r2.author.name === "Customer");
check("review: rating, date and text", r0.reviewRating.ratingValue === 5 && r0.reviewRating.bestRating === 5 && r0.datePublished === "2026-11-10" && r0.reviewBody === "Review text 0" && r0.name === "Great work");
check("review: absent text / title are omitted, not invented", !("reviewBody" in r1) && !("name" in r2) && !("name" in r1));
check("review: connected by nesting in the business (no stray itemReviewed)", three["@type"] === "LocalBusiness" && !dump(three.review).includes("itemReviewed"));
check("review: no verified claim anywhere", !/verified/i.test(dump(three)));
check("review: date given as an ISO string also works", profileJsonLd(profile(), { count: 1, average: 5, items: [review(0, { date: "2026-11-02T10:00:00.000Z" })] }).review[0].datePublished === "2026-11-02");

// ---------- 2. LocalBusiness enrichment ----------
check("knowsAbout = the published services", dump(three.knowsAbout) === dump(["Reels Shoot", "Wedding Photography"]));
check("priceRange from real package prices", three.priceRange === "₹1,999–₹24,999", three.priceRange);
check("priceRange single price", profileJsonLd(profile({ services: [{ slug: "a", name: "A", from: 1999, to: 1999 }] })).priceRange === "₹1,999");
check("makesOffer: one Offer per service with INR price spec", three.makesOffer.length === 2 && three.makesOffer[0].priceSpecification.minPrice === 1999 && three.makesOffer[0].priceSpecification.maxPrice === 5999 && three.makesOffer[0].priceSpecification.priceCurrency === "INR");
check("phones listed as published on the profile", three.additionalProperty?.[0]?.value === "Apple iPhone 17 Pro, Samsung Galaxy S25");
check("existing properties kept (sameAs, address, areaServed, @id)", three.sameAs?.[0] === "https://instagram.com/studioa" && three.address?.addressLocality === "Bangalore" && three.areaServed && String(three["@id"]).endsWith("#business"));
const bare = profileJsonLd(profile({ services: [], models: [] }));
check("no services / phones: nothing invented", !("knowsAbout" in bare) && !("priceRange" in bare) && !("makesOffer" in bare) && !("additionalProperty" in bare));
const svcData = { service: { slug: "reels-shoot", name: "Reels Shoot", description: null }, packages: [{ name: "Basic", level: "basic", offerPrice: 1999, facts: { deliveryDays: 3, reels: 2, editedPhotos: null }, images: [] }], portfolio: [] };
const svc = serviceJsonLd(profile(), svcData);
const offered = three.makesOffer.find((o) => o.itemOffered.serviceType === "Reels Shoot").itemOffered;
check("Service node and makesOffer share one @id and one name (no conflicting entity)", svc["@id"] === offered["@id"] && svc.name === offered.name && svc.serviceType === offered.serviceType);
check("Service node keeps its offers", svc.offers?.[0]?.price === 1999);

// ---------- 3. Listing items ----------
const full = listItemJsonLd({ slug: "studio-a", name: "Studio A", city: "Bangalore", state: "Karnataka", priceFrom: 1999, priceTo: 24999, rating: { average: 4.46, count: 7 } });
check("list item: name, URL, price and rating", full.name === "Studio A" && full.url.endsWith("/phone-photographers/p/studio-a") && full.priceRange === "₹1,999–₹24,999" && full.makesOffer.lowPrice === 1999 && full.makesOffer.highPrice === 24999 && full.aggregateRating.ratingValue === 4.5 && full.aggregateRating.reviewCount === 7);
const noPrice = listItemJsonLd({ slug: "b", name: "B", city: null, state: null, priceFrom: null, priceTo: null, rating: null });
check("list item: missing price and rating are omitted", !("priceRange" in noPrice) && !("makesOffer" in noPrice) && !("aggregateRating" in noPrice) && !("address" in noPrice));
check("list item: rating but no reviews is omitted", !("aggregateRating" in listItemJsonLd({ slug: "c", name: "C", city: "X", state: "Y", priceFrom: 100, priceTo: null, rating: { average: 0, count: 0 } })));
check("list item: price with no upper bound", listItemJsonLd({ slug: "c", name: "C", city: "X", state: "Y", priceFrom: 100, priceTo: null, rating: null }).priceRange === "₹100");
check("list item has no @id (cannot clash with the profile page's business node)", !("@id" in full));

// ---------- Privacy / syntax ----------
const all = dump([three, svc, full, noPrice, bare]);
check("no phone number, WhatsApp number or email in any output", !all.includes("98765") && !all.includes(WHATSAPP) && !/@[a-z0-9-]+\.[a-z]{2,}/i.test(all) && !/"telephone"|"email"/.test(all));
check("output is valid JSON and round-trips", dump(JSON.parse(all)) === all);
console.log(failed ? `\n${failed} FAILED` : "\nall passed"); process.exit(failed ? 1 : 0);
