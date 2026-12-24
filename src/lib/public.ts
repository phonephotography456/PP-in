import "server-only";
import { and, asc, count, desc, eq, gte, ilike, inArray, isNotNull, lt, lte, or, sql, type AnyColumn, type SQL } from "drizzle-orm";
import { connection } from "next/server";
import { cacheLife, cacheTag } from "next/cache";
import { CONTENT_KEY, FAQ_KEY, PAGE_KEY, parseEdits, parseFaqs } from "./page-seo";
import { sanitizeDoc } from "./rich-text";
import { CACHE_LIFE, type CacheLifeName } from "@/lib/cache-life";
import { BLOG_TAG, HOME_TAG, INDEX_TAG, PUBLIC_TAG, blogPostTag, landingTag, locationTags, photographerTag } from "@/lib/cache-tags";
import {
  blogPosts, cities, homepageBanners, homepageFeaturedItems, homepageSections, packageImages, packages, photographerPhones, photographers,
  photographerServices, packageRank, portfolioImages, portfolioSegments, serviceReviews, services, siteSettings, smartphoneBrands, smartphoneModels, states,
} from "@/db/schema";
import { withAnon } from "@/db/with-anon";
import { DEFAULT_COPYRIGHT, parseSocial } from "@/lib/footer";
import { LEVELS, PRICE_RANGES, youtubeId, type Category, type Level } from "@/lib/format";
import { effectiveCategory } from "@/lib/category";
import { BUDGET_BIT, type Offer } from "@/lib/offers";
import { findBlogPost, findLandingPage, publishedBlog, publishedLanding } from "@/lib/cms";
import { photographerPositions, pickPackageIds, rankPosition } from "@/lib/ranking";
import { pageOffset } from "@/lib/page-offset";
import { findListing, findLocation, findService, type Tx } from "@/lib/resolve";

/**
 * Every public read goes through withAnon: the `anon` role + RLS decide visibility. The explicit status
 * predicates below repeat those rules on purpose (defence in depth, and they keep the SQL readable).
 *
 * Reads are cached ("use cache" + pub()): visitors are served from memory and the DB is hit once per cache
 * entry, not once per request. Writes invalidate only the tags they touch (lib/invalidate.ts), so edits show at once.
 */
export { PUBLIC_TAG };
/**
 * Call first inside a "use cache" function. `life` = lifetime profile from next.config.ts (target lifetimes per page
 * type); tags = the narrow invalidation tags of lib/cache-tags.ts. Every entry also carries PUBLIC_TAG (flush all).
 */
type Life = CacheLifeName;
const pub = (life: Life, ...tags: string[]) => {
  cacheLife(CACHE_LIFE[life]);
  cacheTag(PUBLIC_TAG, ...tags);
};
/** Lifetime of a read filtered by location / service: the page type it mostly serves. */
const lifeOf = (f: { state?: string; city?: string; service?: string }): Life => (f.city ? "city" : f.state ? "state" : f.service ? "service" : "public");

/** Uncached read, only for unbounded input (free-text search) that must not fill the cache. */
const dynamic = async <T>(fn: (tx: Tx) => Promise<T>) => {
  await connection(); // public data is read per request, never baked into the build
  return withAnon(fn);
};

export const PAGE_SIZE = 12;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const num = (v: string | null) => Number(v ?? 0);

// ---------- Master data (small, cached a few minutes) ----------
/** The photographer has something to show: a published package of an active service. */
const hasOffer = (photographerId: SQL) => sql`exists (select 1 from ${packages} pk join ${services} s on s.id = pk.service_id where pk.photographer_id = ${photographerId} and pk.status = 'published' and s.status = 'active')`;
/** Only locations with such an approved photographer are shown or linked (filters, homepage, /locations, llms.txt). */
const stateHasPhotographers = sql`exists (select 1 from ${photographers} p where p.state_id = ${states.id} and p.status = 'approved' and ${hasOffer(sql`p.id`)})`;
const cityHasPhotographers = sql`exists (select 1 from ${photographers} p where p.city_id = ${cities.id} and p.status = 'approved' and ${hasOffer(sql`p.id`)})`;

export type FilterOptions = Awaited<ReturnType<typeof getFilterOptions>>;

/** `budget` = a landing page's own price bounds, offered as price "lp". */
export async function getFilterOptions(budget?: { min?: number; max?: number }) {
  "use cache";
  pub("public", INDEX_TAG);
  return withAnon(async (tx) => {
    const [svc, st, ci, models, offerRows] = await Promise.all([
      tx.select({ slug: services.slug, name: services.name, description: services.description, showOnHome: services.showOnHome }).from(services).where(eq(services.status, "active")).orderBy(asc(services.sortOrder), asc(services.name)),
      tx.select({ slug: states.slug, name: states.name }).from(states).where(and(eq(states.isActive, true), stateHasPhotographers)).orderBy(asc(states.sortOrder), asc(states.name)),
      tx.select({ slug: cities.slug, name: cities.name, stateSlug: states.slug }).from(cities).innerJoin(states, eq(states.id, cities.stateId)).where(and(eq(cities.isActive, true), eq(states.isActive, true), cityHasPhotographers)).orderBy(asc(cities.sortOrder), asc(cities.name)),
      tx
        .select({ id: smartphoneModels.id, name: smartphoneModels.name, brand: smartphoneBrands.name, brandSlug: smartphoneBrands.slug })
        .from(smartphoneModels)
        .innerJoin(smartphoneBrands, eq(smartphoneBrands.id, smartphoneModels.brandId))
        .where(and(eq(smartphoneModels.status, "active"), eq(smartphoneBrands.status, "active")))
        .orderBy(asc(smartphoneBrands.sortOrder), asc(smartphoneBrands.name), asc(smartphoneModels.sortOrder), asc(smartphoneModels.name)),
      // What search can actually return (same rules as packageWhere): the public filters offer only these combinations.
      // Grouped to (service, city, level, price class) with the phone models as a list: one row per package and model
      // was megabytes in the browser. See lib/offers.ts.
      tx
        .select({
          service: services.slug, state: states.slug, city: cities.slug, level: packages.level, price: priceClass(budget),
          models: sql<string[]>`array_remove(array_agg(distinct ${photographerPhones.modelId}), null)`,
        })
        .from(packages)
        .innerJoin(photographers, eq(photographers.id, packages.photographerId))
        .innerJoin(services, eq(services.id, packages.serviceId))
        .innerJoin(cities, eq(cities.id, photographers.cityId))
        .innerJoin(states, eq(states.id, photographers.stateId))
        .leftJoin(photographerPhones, eq(photographerPhones.photographerId, photographers.id))
        .where(packageWhere({}))
        .groupBy(sql`1, 2, 3, 4, 5`),
    ]);
    const brands: { slug: string; name: string; models: { id: string; name: string }[] }[] = [];
    for (const m of models) {
      let b = brands.find((x) => x.slug === m.brandSlug);
      if (!b) brands.push((b = { slug: m.brandSlug, name: m.brand, models: [] }));
      b.models.push({ id: m.id, name: m.name });
    }
    const serviceAt = new Map(svc.map((s, i) => [s.slug, i]));
    const cityAt = new Map(ci.map((c, i) => [`${c.stateSlug}/${c.slug}`, i]));
    const modelAt = new Map(brands.flatMap((b) => b.models).map((m, i) => [m.id, i]));
    const offers = offerRows.flatMap((o): Offer[] => {
      const s = serviceAt.get(o.service);
      const c = cityAt.get(`${o.state}/${o.city}`);
      // An inactive model is not in the list and so can never be chosen.
      return s === undefined || c === undefined ? [] : [[s, c, LEVELS.indexOf(o.level), o.price, o.models.flatMap((m) => modelAt.get(m) ?? [])]];
    });
    return { services: svc, states: st, cities: ci, brands, offers };
  });
}

/** Which price ranges (and the page budget) an offer price falls in, as the bits of lib/offers.ts. */
function priceClass(budget?: { min?: number; max?: number }) {
  const bits = PRICE_RANGES.map((r, i) => sql`case when ${packages.offerPrice} >= ${r.min} and ${packages.offerPrice} < ${r.max} then ${sql.raw(String(1 << i))} else 0 end`);
  if (budget) {
    const inside = and(
      budget.min !== undefined ? gte(packages.offerPrice, String(budget.min)) : undefined,
      budget.max !== undefined ? lte(packages.offerPrice, String(budget.max)) : undefined,
    );
    bits.push(sql`case when ${inside ?? sql`true`} then ${sql.raw(String(BUDGET_BIT))} else 0 end`);
  }
  return sql<number>`(${sql.join(bits, sql` + `)})::int`;
}

// ---------- Package cards (homepage, search, service pages) ----------
export type Filters = {
  service?: string; state?: string; city?: string; phone?: string; price?: string; level?: string; q?: string;
  /** "price" = cheapest first; otherwise the recommended order (lib/ranking.ts). */
  sort?: string;
  /** Exact offer-price bounds (inclusive). Set by CMS landing pages only, never from the URL. */
  minPrice?: number; maxPrice?: number;
};

/** Optional package extras: null = photographer did not say (not shown). */
export type PackageExtras = { travelStay: boolean | null; location: boolean | null; makeup: boolean | null; costume: boolean | null };
const toExtras = (r: { travelStayIncluded: boolean | null; locationIncluded: boolean | null; makeupIncluded: boolean | null; costumeIncluded: boolean | null }): PackageExtras => ({
  travelStay: r.travelStayIncluded, location: r.locationIncluded, makeup: r.makeupIncluded, costume: r.costumeIncluded,
});

/** An extra is visible only when the admin enabled it for the service. */
const gated = (enabled: AnyColumn, value: AnyColumn) => sql<boolean | null>`case when ${enabled} then ${value} end`;

/** Reels, edited photos and delivery days; null only on packages that predate the mandatory fields. */
export type PackageFacts = { reels: number | null; editedPhotos: number | null; deliveryDays: number | null };
const toFacts = (r: { reelsCount: number | null; editedPhotosCount: number | null; deliveryDays: number | null }): PackageFacts => ({
  reels: r.reelsCount, editedPhotos: r.editedPhotosCount, deliveryDays: r.deliveryDays,
});

export type PackageCardData = {
  id: string;
  level: Level;
  name: string;
  basePrice: number;
  offerPrice: number;
  shortDescription: string | null;
  extras: PackageExtras;
  facts: PackageFacts;
  image: string | null;
  serviceSlug: string;
  serviceName: string;
  /** Approved reviews of this photographer's service (same scope as the profile's Reviews section); null when none. */
  rating: { average: number; count: number } | null;
  /** Paid placement: the card must say so. */
  sponsored?: boolean;
  photographer: PhotographerLite;
};
export type PhotographerLite = {
  slug: string; name: string; logo: string | null; city: string | null; state: string | null;
  phone: string | null; whatsapp: string | null; phoneModel: string | null; category: Category;
  /** Locality inside the city (areas), shown before the city on cards; null when not set. */
  area: string | null;
};

const phoneMatch = (phone: string): SQL => {
  const exists = (cond: SQL) =>
    sql`exists (select 1 from ${photographerPhones} pp join ${smartphoneModels} m on m.id = pp.model_id join ${smartphoneBrands} b on b.id = m.brand_id
      where pp.photographer_id = ${photographers.id} and m.status = 'active' and b.status = 'active' and ${cond})`;
  if (phone.startsWith("b:")) return exists(sql`b.slug = ${phone.slice(2)}`);
  return UUID.test(phone) ? exists(sql`m.id = ${phone}`) : sql`false`;
};

function packageWhere(f: Filters): SQL {
  const range = PRICE_RANGES.find((r) => r.id === f.price);
  const q = f.q?.trim().slice(0, 80);
  const like = q ? `%${q.replace(/[\\%_]/g, "\\$&")}%` : null;
  const conds: (SQL | undefined)[] = [
    eq(packages.status, "published"),
    eq(photographers.status, "approved"),
    eq(services.status, "active"),
    eq(cities.isActive, true),
    eq(states.isActive, true),
    f.service ? eq(services.slug, f.service) : undefined,
    f.state ? eq(states.slug, f.state) : undefined,
    f.city ? eq(cities.slug, f.city) : undefined,
    f.level && (LEVELS as readonly string[]).includes(f.level) ? eq(packages.level, f.level as Level) : undefined,
    f.phone ? phoneMatch(f.phone) : undefined,
    range ? and(gte(packages.offerPrice, String(range.min)), lt(packages.offerPrice, String(range.max))) : undefined,
    f.minPrice !== undefined ? gte(packages.offerPrice, String(f.minPrice)) : undefined,
    f.maxPrice !== undefined ? lte(packages.offerPrice, String(f.maxPrice)) : undefined,
    like ? or(ilike(photographers.businessName, like), ilike(cities.name, like), ilike(states.name, like), ilike(services.name, like)) : undefined,
  ];
  return and(...conds)!;
}

const packageFrom = <T extends Tx>(tx: T) => {
  // First banner image and first active phone model per card, as LATERAL joins: evaluated once per result row after
  // filtering, each an indexed lookup (package_images (package_id, sort_order), photographer_phones (photographer_id, …)).
  const firstImage = tx.select({ url: packageImages.imageUrl }).from(packageImages)
    .where(eq(packageImages.packageId, packages.id)).orderBy(asc(packageImages.sortOrder), asc(packageImages.createdAt)).limit(1).as("first_image");
  const firstPhone = tx.select({ model: smartphoneModels.name }).from(photographerPhones)
    .innerJoin(smartphoneModels, eq(smartphoneModels.id, photographerPhones.modelId))
    .where(and(eq(photographerPhones.photographerId, photographers.id), eq(smartphoneModels.status, "active")))
    .orderBy(asc(photographerPhones.createdAt)).limit(1).as("first_phone");
  // Review average + count for this photographer's service (service_reviews_approved_target_idx).
  const rating = tx.select({ avg: sql<string | null>`avg(${serviceReviews.rating})`.as("avg"), n: count().as("n") }).from(serviceReviews)
    .where(and(eq(serviceReviews.photographerId, photographers.id), eq(serviceReviews.serviceId, packages.serviceId), eq(serviceReviews.status, "approved")))
    .as("rating");
  return {
    base: tx
      .select({
        id: packages.id, level: packages.level, name: packages.name, base: packages.basePrice, offer: packages.offerPrice, short: packages.shortDescription,
        travelStayIncluded: gated(services.travelStayEnabled, packages.travelStayIncluded), locationIncluded: gated(services.locationEnabled, packages.locationIncluded),
        makeupIncluded: gated(services.makeupEnabled, packages.makeupIncluded), costumeIncluded: gated(services.costumeEnabled, packages.costumeIncluded),
        reelsCount: packages.reelsCount, editedPhotosCount: packages.editedPhotosCount, deliveryDays: packages.deliveryDays,
        image: sql<string | null>`${firstImage.url}`,
        serviceSlug: services.slug, serviceName: services.name,
        pSlug: photographers.slug, pName: photographers.businessName, pLogo: sql<string | null>`coalesce(${photographers.logoUrl}, ${photographers.profilePhotoUrl})`,
        phone: photographers.phone, whatsapp: photographers.whatsapp, city: cities.name, state: states.name, category: effectiveCategory,
        area: sql<string | null>`(select a.name from areas a where a.id = ${photographers.areaId})`,
        phoneModel: sql<string | null>`${firstPhone.model}`,
        ratingAvg: sql<string | null>`${rating.avg}`, ratingCount: sql<number>`${rating.n}::int`,
      })
      .from(packages)
      .innerJoin(photographers, eq(photographers.id, packages.photographerId))
      .innerJoin(services, eq(services.id, packages.serviceId))
      .innerJoin(cities, eq(cities.id, photographers.cityId))
      .innerJoin(states, eq(states.id, photographers.stateId))
      .leftJoinLateral(firstImage, sql`true`)
      .leftJoinLateral(firstPhone, sql`true`)
      .leftJoinLateral(rating, sql`true`),
  };
};

type PkgRow = Awaited<ReturnType<ReturnType<typeof packageFrom>["base"]["limit"]>>[number];
const toCard = (r: PkgRow): PackageCardData => ({
  id: r.id, level: r.level, name: r.name, basePrice: num(r.base), offerPrice: num(r.offer), shortDescription: r.short, extras: toExtras(r), facts: toFacts(r), image: r.image,
  serviceSlug: r.serviceSlug, serviceName: r.serviceName,
  rating: r.ratingCount > 0 && r.ratingAvg !== null ? { average: Number(r.ratingAvg), count: r.ratingCount } : null,
  photographer: { slug: r.pSlug, name: r.pName, logo: r.pLogo, city: r.city, state: r.state, area: r.area, phone: r.phone, whatsapp: r.whatsapp, phoneModel: r.phoneModel, category: r.category },
});

const searchQuery = (f: Filters, limit: number, page: number) => async (tx: Tx) => {
  // Two steps: pick this page's ids (filter + rank + total), then load card details for those only.
  const { picked, total } = await pickPackageIds(tx, packageWhere(f), f.sort, limit, pageOffset(page, limit));
  const rows = picked.length ? await packageFrom(tx).base.where(inArray(packages.id, picked.map((x) => x.id))) : [];
  const cards = new Map(rows.map((r) => [r.id, toCard(r)]));
  return { items: picked.flatMap((x) => { const card = cards.get(x.id); return card ? [{ ...card, sponsored: x.sponsored }] : []; }), total };
};

async function searchCached(f: Filters, limit: number, page: number) {
  "use cache";
  pub(lifeOf(f), ...locationTags(f));
  return withAnon(searchQuery(f, limit, page));
}

export async function searchPackages(f: Filters, opts: { page?: number; limit?: number } = {}) {
  const limit = opts.limit ?? PAGE_SIZE;
  const page = Math.max(1, opts.page ?? 1);
  // Free text is unbounded input: it runs uncached so random queries cannot fill the cache.
  return f.q?.trim() ? dynamic(searchQuery(f, limit, page)) : searchCached(f, limit, page);
}

/** Homepage mix for one service: 1 Basic, 2 Standard, 1 Premium, each from a different photographer (cheapest first within a level). Short of a level, other levels fill up to 4. */
const SHOWCASE_SLOTS: Level[] = ["basic", "standard", "standard", "premium"];
export async function getServiceShowcase(f: Filters & { service: string }) {
  "use cache";
  pub("home", HOME_TAG, ...locationTags(f));
  return withAnon(async (tx) => {
    // The mix needs at most SHOWCASE_SLOTS.length different photographers per level. Rank in SQL: a plain "cheapest N"
    // cut-off lost the dearer levels (premium) once a service had more than N cheaper packages.
    const best = tx
      .selectDistinctOn([packages.level, packages.photographerId], { id: packages.id, level: packages.level, pos: rankPosition.as("pos") })
      .from(packages)
      .innerJoin(photographers, eq(photographers.id, packages.photographerId))
      .innerJoin(services, eq(services.id, packages.serviceId))
      .innerJoin(cities, eq(cities.id, photographers.cityId))
      .innerJoin(states, eq(states.id, photographers.stateId))
      .leftJoin(packageRank, eq(packageRank.packageId, packages.id))
      .where(packageWhere({ ...f, level: undefined }))
      .orderBy(packages.level, packages.photographerId, asc(rankPosition), asc(packages.offerPrice), asc(packages.id))
      .as("best");
    const ranked = tx
      .select({ id: best.id, rank: sql<number>`row_number() over (partition by ${best.level} order by ${best.pos}, ${best.id})`.as("rank") })
      .from(best)
      .as("ranked");
    // Ids first, cards second: as one query the card joins and their lateral lookups ran for every matching package.
    const ids = await tx.select({ id: ranked.id }).from(ranked).where(sql`${ranked.rank} <= ${SHOWCASE_SLOTS.length}`);
    if (!ids.length) return [];
    const rows = await packageFrom(tx).base
      .where(inArray(packages.id, ids.map((x) => x.id)))
      .orderBy(sql`(select position from package_rank where package_id = "packages"."id")`, asc(packages.offerPrice), asc(packages.id));
    const pool = rows.map(toCard);
    const used = new Set<string>();
    const picked: PackageCardData[] = [];
    const take = (match: (k: PackageCardData) => boolean) => {
      const k = pool.find((x) => !picked.includes(x) && !used.has(x.photographer.slug) && match(x));
      if (k) { picked.push(k); used.add(k.photographer.slug); }
    };
    for (const level of SHOWCASE_SLOTS) take((k) => k.level === level);
    while (picked.length < SHOWCASE_SLOTS.length && pool.some((x) => !picked.includes(x) && !used.has(x.photographer.slug))) take(() => true);
    return picked.sort((a, b) => LEVELS.indexOf(a.level) - LEVELS.indexOf(b.level));
  });
}

// ---------- Photographer cards (listings, homepage) ----------
/** `priceFrom`/`priceTo`: lowest and highest offer price over all published packages; `rating`: all approved service reviews combined. */
export type PhotographerCardData = PhotographerLite & {
  cover: string | null; services: string[];
  priceFrom: number | null; priceTo: number | null; rating: { average: number; count: number } | null;
};

type PhotographerFilters = { state?: string; city?: string; service?: string; category?: Category; phone?: string; price?: string };

const photographerWhere = (f: PhotographerFilters) => {
  const range = PRICE_RANGES.find((r) => r.id === f.price);
  return and(
    eq(photographers.status, "approved"),
    f.state ? eq(states.slug, f.state) : undefined,
    f.city ? eq(cities.slug, f.city) : undefined,
    f.category ? sql`${effectiveCategory} = ${f.category}` : undefined,
    f.service
      ? sql`exists (select 1 from ${packages} pk join ${services} s on s.id = pk.service_id where pk.photographer_id = ${photographers.id} and pk.status = 'published' and s.status = 'active' and s.slug = ${f.service})`
      : undefined,
    f.phone ? phoneMatch(f.phone) : undefined,
    range
      ? sql`exists (select 1 from ${packages} pk where pk.photographer_id = ${photographers.id} and pk.status = 'published' and pk.offer_price >= ${String(range.min)} and pk.offer_price < ${String(range.max)})`
      : undefined,
  )!;
};

const photographerCols = {
  id: photographers.id, slug: photographers.slug, name: photographers.businessName,
  logo: sql<string | null>`coalesce(${photographers.logoUrl}, ${photographers.profilePhotoUrl})`,
  cover: photographers.bannerUrl, phone: photographers.phone, whatsapp: photographers.whatsapp, city: cities.name, state: states.name, category: effectiveCategory,
  area: sql<string | null>`(select a.name from areas a where a.id = ${photographers.areaId})`,
  phoneModel: sql<string | null>`(select m.name from ${photographerPhones} pp join ${smartphoneModels} m on m.id = pp.model_id where pp.photographer_id = ${photographers.id} and m.status = 'active' order by pp.created_at limit 1)`,
};

/** Attaches each photographer's active service names with one batched query (no N+1). */
async function withServices(tx: Tx, rows: (Omit<PhotographerCardData, "services" | "priceFrom" | "priceTo" | "rating"> & { id: string })[]): Promise<PhotographerCardData[]> {
  if (!rows.length) return [];
  const ids = rows.map((r) => r.id);
  const [svc, prices, reviews] = await Promise.all([
    tx.select({ photographerId: photographerServices.photographerId, name: services.name })
      .from(photographerServices)
      .innerJoin(services, eq(services.id, photographerServices.serviceId))
      .where(and(inArray(photographerServices.photographerId, ids), eq(services.status, "active")))
      .orderBy(asc(services.sortOrder), asc(services.name)),
    tx.select({ photographerId: packages.photographerId, from: sql<string>`min(${packages.offerPrice})`, to: sql<string>`max(${packages.offerPrice})` })
      .from(packages).innerJoin(services, eq(services.id, packages.serviceId))
      .where(and(inArray(packages.photographerId, ids), eq(packages.status, "published"), eq(services.status, "active")))
      .groupBy(packages.photographerId),
    tx.select({ photographerId: serviceReviews.photographerId, avg: sql<string>`avg(${serviceReviews.rating})`, n: count() })
      .from(serviceReviews)
      .where(and(inArray(serviceReviews.photographerId, ids), eq(serviceReviews.status, "approved")))
      .groupBy(serviceReviews.photographerId),
  ]);
  return rows.map(({ id, ...r }) => {
    const price = prices.find((x) => x.photographerId === id);
    const review = reviews.find((x) => x.photographerId === id);
    return {
      ...r,
      services: svc.filter((s) => s.photographerId === id).map((s) => s.name),
      priceFrom: price ? num(price.from) : null, priceTo: price ? num(price.to) : null,
      rating: review && review.n > 0 ? { average: Number(review.avg), count: review.n } : null,
    };
  });
}

export async function listPhotographers(f: PhotographerFilters, page = 1) {
  "use cache";
  pub(lifeOf(f), ...locationTags(f));
  return withAnon(async (tx) => {
    const where = photographerWhere(f);
    const from = () => tx.select({ ...photographerCols, total: sql<number>`count(*) over ()::int` }).from(photographers).leftJoin(cities, eq(cities.id, photographers.cityId)).leftJoin(states, eq(states.id, photographers.stateId));
    // Location-filtered pages need an active location; the unfiltered list keeps photographers without one out too.
    const active = and(where, eq(cities.isActive, true), eq(states.isActive, true));
    const positions = photographerPositions(tx, f.service);
    const rows = await from()
      .leftJoin(positions, eq(positions.photographerId, photographers.id))
      .where(active)
      .orderBy(sql`${positions.best} asc nulls last`, desc(photographers.createdAt), asc(photographers.id))
      .limit(PAGE_SIZE)
      .offset(pageOffset(page, PAGE_SIZE));
    // count(*) over () = all matches before the LIMIT; a page past the end has no rows (the page then shows "none").
    // eslint-disable-next-line @typescript-eslint/no-unused-vars -- total is split off the card rows
    return { items: await withServices(tx, rows.map(({ total: _total, ...r }) => r)), total: rows[0]?.total ?? 0 };
  });
}

// ---------- Homepage ----------
export async function getBanner() {
  "use cache";
  pub("home", HOME_TAG);
  return withAnon(async (tx) => {
    const [b] = await tx.select().from(homepageBanners).where(eq(homepageBanners.isActive, true)).orderBy(asc(homepageBanners.sortOrder), desc(homepageBanners.createdAt)).limit(1);
    return b ?? null;
  });
}

/**
 * Homepage location strip: states and cities the admin gave a logo, linking to their pages. Only places whose page
 * is indexable are shown (same rule as countPhotographers: an approved photographer in an active city of that place).
 */
export async function getLocationStrip() {
  "use cache";
  pub("home", HOME_TAG, INDEX_TAG);
  return withAnon(async (tx) => {
    const [st, ci] = await Promise.all([
      tx.select({ name: states.name, slug: states.slug, imageUrl: states.imageUrl }).from(states)
        // Active places with an uploaded logo (State & city logos section), and only while their page has packages.
        .where(and(eq(states.isActive, true), isNotNull(states.imageUrl), stateHasPhotographers))
        .orderBy(asc(states.sortOrder), asc(states.name)),
      tx.select({ name: cities.name, slug: cities.slug, stateSlug: states.slug, imageUrl: cities.imageUrl }).from(cities)
        .innerJoin(states, eq(states.id, cities.stateId))
        .where(and(eq(cities.isActive, true), eq(states.isActive, true), isNotNull(cities.imageUrl), cityHasPhotographers)).orderBy(asc(cities.sortOrder), asc(cities.name)),
    ]);
    return [
      ...st.map((s) => ({ key: `s:${s.slug}`, name: s.name, href: `/phone-photographers/${s.slug}`, imageUrl: s.imageUrl! })),
      ...ci.map((c) => ({ key: `c:${c.stateSlug}/${c.slug}`, name: c.name, href: `/phone-photographers/${c.stateSlug}/${c.slug}`, imageUrl: c.imageUrl! })),
    ];
  });
}

/** Keys of homepage sections the admin switched off. */
export async function getHiddenSections() {
  "use cache";
  pub("home", HOME_TAG);
  return withAnon(async (tx) => {
    const rows = await tx.select({ key: homepageSections.key }).from(homepageSections).where(eq(homepageSections.isActive, false));
    return new Set(rows.map((r) => r.key));
  });
}

/** Admin-set logo, favicon, footer copyright line and social links (logo/favicon null = built-in default). Shared by the site header/footer and root metadata. */
export async function getBranding() {
  "use cache";
  pub("public");
  return withAnon(async (tx) => {
    const rows = await tx.select().from(siteSettings).where(inArray(siteSettings.key, ["logo_url", "favicon_url", "footer_copyright", "footer_social"]));
    const get = (k: string) => rows.find((r) => r.key === k)?.value ?? null;
    return { logoUrl: get("logo_url"), faviconUrl: get("favicon_url"), copyright: get("footer_copyright") ?? DEFAULT_COPYRIGHT, social: parseSocial(get("footer_social")) };
  });
}

/** Admin-set H1 / title / meta description of one page (empty = the page's own defaults). */
export async function getPageEdits(path: string) {
  "use cache";
  pub("public");
  return withAnon(async (tx) => {
    const [row] = await tx.select({ value: siteSettings.value }).from(siteSettings).where(eq(siteSettings.key, PAGE_KEY + path));
    return parseEdits(row?.value);
  });
}

/** Written content below the cards (Admin > Page Details), or null. */
export async function getPageContent(path: string) {
  "use cache";
  pub("public");
  return withAnon(async (tx) => {
    const [row] = await tx.select({ value: siteSettings.value }).from(siteSettings).where(eq(siteSettings.key, CONTENT_KEY + path));
    return row ? sanitizeDoc(row.value) : null;
  });
}

/** Admin FAQs of a page (Admin > Page Details > FAQs); empty list when none. */
export async function getPageFaqs(path: string) {
  "use cache";
  pub("public");
  return withAnon(async (tx) => {
    const [row] = await tx.select({ value: siteSettings.value }).from(siteSettings).where(eq(siteSettings.key, FAQ_KEY + path));
    return parseFaqs(row?.value);
  });
}

export async function getFeaturedPhotographers() {
  "use cache";
  pub("home", HOME_TAG, INDEX_TAG);
  return withAnon(async (tx) => {
    const rows = await tx
      .select(photographerCols)
      .from(homepageFeaturedItems)
      .innerJoin(photographers, eq(photographers.id, homepageFeaturedItems.photographerId))
      .innerJoin(cities, eq(cities.id, photographers.cityId))
      .innerJoin(states, eq(states.id, photographers.stateId))
      .where(and(eq(homepageFeaturedItems.isActive, true), eq(photographers.status, "approved"), eq(cities.isActive, true), eq(states.isActive, true)))
      .orderBy(asc(homepageFeaturedItems.sortOrder), asc(homepageFeaturedItems.createdAt))
      .limit(8);
    return withServices(tx, rows);
  });
}

export async function getStatesWithCounts() {
  "use cache";
  pub("state", INDEX_TAG);
  return withAnon(async (tx) => {
    const rows = await tx
      .select({
        slug: states.slug, name: states.name,
        // Same rules as the state page: only active cities that have approved photographers, and photographers in those cities.
        // "states"."id" is written out: drizzle renders ${states.id} unqualified inside a select, which is ambiguous in these subqueries.
        cities: sql<number>`(select count(*)::int from ${cities} c where c.state_id = "states"."id" and c.is_active and exists (select 1 from ${photographers} p where p.city_id = c.id and p.status = 'approved' and ${hasOffer(sql`p.id`)}))`,
        photographers: sql<number>`(select count(*)::int from ${photographers} p join ${cities} c on c.id = p.city_id where c.state_id = "states"."id" and c.is_active and p.status = 'approved' and ${hasOffer(sql`p.id`)})`,
      })
      .from(states)
      .where(and(eq(states.isActive, true), stateHasPhotographers))
      .orderBy(asc(states.sortOrder), asc(states.name));
    return rows;
  });
}

export async function getLocations() {
  "use cache";
  pub("public", INDEX_TAG);
  return withAnon(async (tx) => {
    // Approved photographers per city: one grouped aggregate, inner-joined (so cities without any drop out, which is
    // what the old EXISTS filter did) instead of a counting subquery plus an EXISTS subquery per city.
    const approved = tx.select({ cityId: photographers.cityId, n: sql<number>`count(*)::int`.as("n") }).from(photographers)
      .where(and(eq(photographers.status, "approved"), hasOffer(sql`"photographers"."id"`))).groupBy(photographers.cityId).as("approved_per_city");
    const rows = await tx
      .select({ state: states.name, stateSlug: states.slug, city: cities.name, citySlug: cities.slug, photographers: approved.n })
      .from(cities)
      .innerJoin(states, eq(states.id, cities.stateId))
      .innerJoin(approved, eq(approved.cityId, cities.id))
      .where(and(eq(cities.isActive, true), eq(states.isActive, true)))
      .orderBy(asc(states.sortOrder), asc(states.name), asc(cities.sortOrder), asc(cities.name));
    const out: { slug: string; name: string; cities: { slug: string; name: string; photographers: number }[] }[] = [];
    for (const r of rows) {
      let s = out.find((x) => x.slug === r.stateSlug);
      if (!s) out.push((s = { slug: r.stateSlug, name: r.state, cities: [] }));
      s.cities.push({ slug: r.citySlug, name: r.city, photographers: r.photographers });
    }
    return out;
  });
}

// ---------- Location / service slug resolution (invalid slug => null => 404) ----------
export async function resolveListing(state: string, second?: string, third?: string) {
  "use cache";
  pub(second ? "city" : "state", ...locationTags({ state, city: second }));
  return withAnon((tx) => findListing(tx, state, second, third));
}
export async function resolveLocation(stateSlug: string, citySlug?: string) {
  "use cache";
  pub(citySlug ? "city" : "state", ...locationTags({ state: stateSlug, city: citySlug }));
  return withAnon((tx) => findLocation(tx, stateSlug, citySlug));
}
export async function resolveService(slug: string) {
  "use cache";
  pub("service", INDEX_TAG);
  return withAnon((tx) => findService(tx, slug));
}

/** Approved photographers (active location) matching the filters. Used for indexability decisions. */
export async function countPhotographers(state?: string, city?: string, service?: string) {
  "use cache";
  pub(lifeOf({ state, city, service }), ...locationTags({ state, city }));
  return withAnon(async (tx) => {
    const [{ total }] = await tx
      .select({ total: count() })
      .from(photographers)
      .innerJoin(cities, eq(cities.id, photographers.cityId))
      .innerJoin(states, eq(states.id, photographers.stateId))
      .where(and(photographerWhere({ state, city, service }), eq(cities.isActive, true), eq(states.isActive, true)));
    return total;
  });
}

export type Coverage = Awaited<ReturnType<typeof getCoverage>>;

/**
 * What is genuinely on offer for a location and/or service: the services available there and the cities that have
 * them, each with its number of approved photographers and lowest published offer price. Same visibility rules as
 * the listings (published package, approved photographer, active service/city/state), so every link built from it
 * points at a page that has listings. Powers internal links and the factual intro text of listing/service pages.
 */
export async function getCoverage(f: { state?: string; city?: string; service?: string }) {
  "use cache";
  pub(lifeOf(f), ...locationTags(f));
  return withAnon(async (tx) => {
    const base = tx
      .select({
        photographer: sql<string>`${photographers.id}`.as("photographer_id"), serviceSlug: sql<string>`${services.slug}`.as("service_slug"), serviceName: sql<string>`${services.name}`.as("service_name"),
        stateSlug: sql<string>`${states.slug}`.as("state_slug"), stateName: sql<string>`${states.name}`.as("state_name"), citySlug: sql<string>`${cities.slug}`.as("city_slug"), cityName: sql<string>`${cities.name}`.as("city_name"),
        price: sql<string>`${packages.offerPrice}`.as("price"),
        serviceSort: sql<number>`${services.sortOrder}`.as("service_sort"), stateSort: sql<number>`${states.sortOrder}`.as("state_sort"), citySort: sql<number>`${cities.sortOrder}`.as("city_sort"),
      })
      .from(packages)
      .innerJoin(photographers, eq(photographers.id, packages.photographerId))
      .innerJoin(services, eq(services.id, packages.serviceId))
      .innerJoin(cities, eq(cities.id, photographers.cityId))
      .innerJoin(states, eq(states.id, photographers.stateId))
      .where(packageWhere(f))
      .as("base");
    // One scan, three groupings (per service, per city, everything): a handful of rows instead of thousands.
    const rows = await tx
      .select({
        serviceSlug: base.serviceSlug, serviceName: base.serviceName, stateSlug: base.stateSlug, stateName: base.stateName, citySlug: base.citySlug, cityName: base.cityName,
        photographers: sql<number>`count(distinct ${base.photographer})::int`, from: sql<string | null>`min(${base.price})`,
      })
      .from(base)
      .groupBy(sql`grouping sets ((${base.serviceSlug}, ${base.serviceName}), (${base.stateSlug}, ${base.stateName}, ${base.citySlug}, ${base.cityName}), ())`)
      // Services in admin order; a place where it first appears going through the services, then by state and city.
      // Arrays compare element by element, so min() is the first (sort order, name) pair. The offset keeps the text sortable.
      .orderBy(
        sql`min(array[(${base.serviceSort}::bigint + 3000000000)::text, ${base.serviceName}])`,
        sql`min(${base.stateSort})`, sql`min(${base.stateName})`, sql`min(${base.citySort})`, sql`min(${base.cityName})`,
      );
    const price = (r: (typeof rows)[number]) => num(r.from);
    const total = rows.find((r) => r.serviceSlug === null && r.citySlug === null);
    return {
      services: rows.filter((r) => r.serviceSlug !== null).map((r) => ({ slug: r.serviceSlug, name: r.serviceName, photographers: r.photographers, from: price(r) })),
      places: rows.filter((r) => r.citySlug !== null).map((r) => ({ stateSlug: r.stateSlug, stateName: r.stateName, citySlug: r.citySlug, cityName: r.cityName, photographers: r.photographers, from: price(r) })),
      photographers: total?.photographers ?? 0,
      from: total?.from ? price(total) : null,
    };
  });
}

/** [min, max] of a nullable aggregate, or null when no package has a value. */
const range = (min: number | null | undefined, max: number | null | undefined): [number, number] | null =>
  min === null || min === undefined || max === null || max === undefined ? null : [min, max];

/**
 * Live facts of one service page (optionally in a place) for the "Quick facts" card: price range of the published
 * packages, package levels on offer and the phone models of the photographers listed. Same visibility rules and cache
 * tags as getCoverage, so it changes together with the listings.
 */
export async function getFactSheet(f: { state?: string; city?: string; service?: string }) {
  "use cache";
  pub(lifeOf(f), ...locationTags(f));
  return withAnon(async (tx) => {
    const where = packageWhere(f);
    // Phone models as a subquery of the stats query below: the whole fact sheet is ONE database round trip.
    const modelRows = tx
      .selectDistinct({ model: sql<string>`${smartphoneModels.name}`.as("model"), brandSort: smartphoneBrands.sortOrder, brand: sql<string>`${smartphoneBrands.name}`.as("brand"), sort: smartphoneModels.sortOrder })
      .from(packages)
      .innerJoin(photographers, eq(photographers.id, packages.photographerId))
      .innerJoin(services, eq(services.id, packages.serviceId))
      .innerJoin(cities, eq(cities.id, photographers.cityId))
      .innerJoin(states, eq(states.id, photographers.stateId))
      .innerJoin(photographerPhones, eq(photographerPhones.photographerId, photographers.id))
      .innerJoin(smartphoneModels, eq(smartphoneModels.id, photographerPhones.modelId))
      .innerJoin(smartphoneBrands, eq(smartphoneBrands.id, smartphoneModels.brandId))
      .where(and(where, eq(smartphoneModels.status, "active"), eq(smartphoneBrands.status, "active")))
      .orderBy(asc(smartphoneBrands.sortOrder), asc(smartphoneBrands.name), asc(smartphoneModels.sortOrder), asc(smartphoneModels.name))
      .limit(12)
      .as("m");
    const [stats] = await tx
      .select({
        models: sql<string[]>`coalesce((select json_agg(${modelRows.model}) from ${modelRows}), '[]'::json)`,
        photographers: sql<number>`count(distinct ${packages.photographerId})::int`,
        packages: sql<number>`count(${packages.id})::int`,
        from: sql<string | null>`min(${packages.offerPrice})`,
        to: sql<string | null>`max(${packages.offerPrice})`,
        levels: sql<string[]>`coalesce(array_agg(distinct ${packages.level}::text), '{}')`,
        // Min/max ignore packages that predate the mandatory fields (null).
        reelsMin: sql<number | null>`min(${packages.reelsCount})`, reelsMax: sql<number | null>`max(${packages.reelsCount})`,
        photosMin: sql<number | null>`min(${packages.editedPhotosCount})`, photosMax: sql<number | null>`max(${packages.editedPhotosCount})`,
        daysMin: sql<number | null>`min(${packages.deliveryDays})`, daysMax: sql<number | null>`max(${packages.deliveryDays})`,
      })
      .from(packages)
      .innerJoin(photographers, eq(photographers.id, packages.photographerId))
      .innerJoin(services, eq(services.id, packages.serviceId))
      .innerJoin(cities, eq(cities.id, photographers.cityId))
      .innerJoin(states, eq(states.id, photographers.stateId))
      .where(where);
    return {
      photographers: stats?.photographers ?? 0,
      packages: stats?.packages ?? 0,
      from: stats?.from ? num(stats.from) : null,
      to: stats?.to ? num(stats.to) : null,
      levels: LEVELS.filter((l) => stats?.levels.includes(l)),
      reels: range(stats?.reelsMin, stats?.reelsMax),
      editedPhotos: range(stats?.photosMin, stats?.photosMax),
      deliveryDays: range(stats?.daysMin, stats?.daysMax),
      models: stats?.models ?? [],
    };
  });
}

/**
 * Active services that have at least one published package: the only service pages that are indexable, so the only
 * ones linked from navigation and hub sections. Order and fields as in getFilterOptions (both reads are cached).
 */
export async function getLinkableServices() {
  const [{ services: all }, cov] = await Promise.all([getFilterOptions(), getCoverage({})]);
  const live = new Set(cov.services.map((s) => s.slug));
  return all.filter((s) => live.has(s.slug));
}

/** Services that have published packages, with their banner image: the internal-link cards shown on blog pages. */
export async function getExploreServices() {
  "use cache";
  pub("public", INDEX_TAG);
  const linkable = await getLinkableServices();
  if (!linkable.length) return [];
  const banners = await withAnon((tx) =>
    tx.select({ slug: services.slug, image: services.bannerImageUrl }).from(services).where(inArray(services.slug, linkable.map((s) => s.slug))));
  return linkable.map((s) => ({ slug: s.slug, name: s.name, description: s.description, image: banners.find((b) => b.slug === s.slug)?.image ?? null }));
}

// ---------- Photographer profile + service page ----------
export type PackageDetail = {
  id: string; level: Level; name: string; basePrice: number; offerPrice: number;
  shortDescription: string | null; inclusions: string[]; detailedDescription: string | null;
  extras: PackageExtras;
  facts: PackageFacts;
  images: { url: string; alt: string | null }[];
};
export type PortfolioImage = { url: string; alt: string | null; segment: string };

export async function getProfile(slug: string) {
  "use cache";
  pub("profile", photographerTag(slug));
  return withAnon(async (tx) => {
    const [p] = await tx
      .select({
        id: photographers.id, slug: photographers.slug, name: photographers.businessName, about: photographers.about,
        profilePhoto: photographers.profilePhotoUrl, logo: photographers.logoUrl, banner: photographers.bannerUrl,
        phone: photographers.phone, whatsapp: photographers.whatsapp, instagram: photographers.instagramUrl,
        youtube: photographers.youtubeUrl, website: photographers.websiteUrl, city: cities.name, state: states.name, stateSlug: states.slug, citySlug: cities.slug,
        category: effectiveCategory,
        area: sql<string | null>`(select a.name from areas a where a.id = ${photographers.areaId})`,
      })
      .from(photographers)
      .leftJoin(cities, and(eq(cities.id, photographers.cityId), eq(cities.isActive, true)))
      .leftJoin(states, and(eq(states.id, photographers.stateId), eq(states.isActive, true)))
      .where(and(eq(photographers.slug, slug), eq(photographers.status, "approved")))
      .limit(1);
    if (!p) return null;

    const [models, svcRows] = await Promise.all([
      tx
        .select({ model: smartphoneModels.name, brand: smartphoneBrands.name })
        .from(photographerPhones)
        .innerJoin(smartphoneModels, eq(smartphoneModels.id, photographerPhones.modelId))
        .innerJoin(smartphoneBrands, eq(smartphoneBrands.id, smartphoneModels.brandId))
        .where(and(eq(photographerPhones.photographerId, p.id), eq(smartphoneModels.status, "active"), eq(smartphoneBrands.status, "active")))
        .orderBy(asc(smartphoneBrands.name), asc(smartphoneModels.name)),
      // Only services that have at least one published package are public (the inner join).
      tx
        .select({ slug: services.slug, name: services.name, from: sql<string>`min(${packages.offerPrice})`, to: sql<string>`max(${packages.offerPrice})` })
        .from(services)
        .innerJoin(packages, and(eq(packages.serviceId, services.id), eq(packages.photographerId, p.id), eq(packages.status, "published")))
        .where(eq(services.status, "active"))
        .groupBy(services.id)
        .orderBy(asc(services.sortOrder), asc(services.name)),
    ]);
    return { ...p, models, services: svcRows.map((s) => ({ ...s, from: num(s.from), to: num(s.to) })) };
  });
}

export const PORTFOLIO_VIDEOS = 3;
export const PORTFOLIO_PHOTOS = 8;

/** Approved portfolio images of one segment (the one whose slug equals the selected service slug). Only that service is loaded. */
async function portfolioFor(tx: Tx, photographerId: string, segmentSlug: string): Promise<PortfolioImage[]> {
  const rows = await tx
    .select({ url: portfolioImages.imageUrl, alt: portfolioImages.altText, segment: portfolioSegments.name, segmentSlug: portfolioSegments.slug })
    .from(portfolioImages)
    .innerJoin(portfolioSegments, eq(portfolioSegments.id, portfolioImages.segmentId))
    .where(and(eq(portfolioSegments.photographerId, photographerId), eq(portfolioSegments.slug, segmentSlug), eq(portfolioImages.status, "approved")))
    .limit(PORTFOLIO_PHOTOS)
    .orderBy(asc(portfolioSegments.sortOrder), asc(portfolioSegments.createdAt), asc(portfolioImages.sortOrder), asc(portfolioImages.createdAt));
  return rows;
}

export type PublicReview = { id: string; rating: number; title: string | null; text: string | null; name: string | null; date: Date; level: Level | null; reply: string | null; repliedAt: Date | null; /** Full-precision timestamp, with id the "load more" cursor. */ at: string };
/** Published packages a customer can review for this photographer, grouped by service. */
export type ReviewTarget = { serviceId: string; serviceName: string; packages: { id: string; level: Level }[] };

export const REVIEWS_FIRST = 50;
export const REVIEWS_MORE = 20;

/** Newest first; id breaks ties so a cursor never skips or repeats a review. */
const reviewRows = (tx: Tx, where: SQL | undefined, limit: number) =>
  tx
    .select({ id: serviceReviews.id, rating: serviceReviews.rating, title: serviceReviews.title, text: serviceReviews.reviewText, name: serviceReviews.reviewerName, date: serviceReviews.submittedAt, level: packages.level, reply: serviceReviews.replyText, repliedAt: serviceReviews.repliedAt, at: sql<string>`${serviceReviews.submittedAt}::text` })
    .from(serviceReviews)
    .leftJoin(packages, eq(packages.id, serviceReviews.packageId))
    .where(where)
    .orderBy(desc(serviceReviews.submittedAt), desc(serviceReviews.id))
    .limit(limit)
    .then((r): PublicReview[] => r);

/** The next page of older reviews. Not cached: every cursor would be a new entry. Only for approved photographers. */
export async function getOlderReviews(photographerId: string, serviceId: string, at: string, id: string) {
  const rows = await withAnon((tx) => reviewRows(tx, and(
    eq(serviceReviews.photographerId, photographerId), eq(serviceReviews.serviceId, serviceId), eq(serviceReviews.status, "approved"),
    sql`(${serviceReviews.submittedAt}, ${serviceReviews.id}) < (${at}::timestamptz, ${id}::uuid)`,
    sql`exists (select 1 from ${photographers} p where p.id = ${photographerId} and p.status = 'approved')`,
  ), REVIEWS_MORE + 1));
  return { items: rows.slice(0, REVIEWS_MORE), hasMore: rows.length > REVIEWS_MORE };
}

/** Approved reviews for one photographer + service. The count and average come from approved rows only. */
async function approvedReviews(tx: Tx, photographerId: string, serviceId: string) {
  const approved = and(eq(serviceReviews.photographerId, photographerId), eq(serviceReviews.serviceId, serviceId), eq(serviceReviews.status, "approved"));
  const [[agg], items] = await Promise.all([
    tx.select({ count: count(), avg: sql<string | null>`avg(${serviceReviews.rating})` }).from(serviceReviews).where(approved),
    reviewRows(tx, approved, REVIEWS_FIRST),
  ]);
  return { count: agg.count, average: agg.avg === null ? null : Number(agg.avg), items };
}

export async function getProfileService(slug: string, serviceSlug: string) {
  "use cache";
  pub("profile", photographerTag(slug));
  return withAnon(async (tx) => {
    const [p] = await tx
      .select({ id: photographers.id })
      .from(photographers)
      .where(and(eq(photographers.slug, slug), eq(photographers.status, "approved")))
      .limit(1);
    if (!p) return null;
    const [service] = await tx.select({ id: services.id, slug: services.slug, name: services.name, description: services.description, travel: services.travelStayEnabled, location: services.locationEnabled, makeup: services.makeupEnabled, costume: services.costumeEnabled }).from(services).where(and(eq(services.slug, serviceSlug), eq(services.status, "active"))).limit(1);
    if (!service) return null;
    const pk = await tx
      .select({
        id: packages.id, level: packages.level, name: packages.name, basePrice: packages.basePrice, offerPrice: packages.offerPrice,
        shortDescription: packages.shortDescription, inclusions: packages.inclusions, detailedDescription: packages.detailedDescription,
        travelStayIncluded: packages.travelStayIncluded, locationIncluded: packages.locationIncluded,
        makeupIncluded: packages.makeupIncluded, costumeIncluded: packages.costumeIncluded,
        reelsCount: packages.reelsCount, editedPhotosCount: packages.editedPhotosCount, deliveryDays: packages.deliveryDays,
      })
      .from(packages)
      .where(and(eq(packages.photographerId, p.id), eq(packages.serviceId, service.id), eq(packages.status, "published")));
    if (!pk.length) return null; // service not offered (or nothing published) => 404
    // Everything below depends only on the photographer, service and packages above: load it in one go.
    const [imgs, portfolio, [segment], published, reviews] = await Promise.all([
      tx.select({ packageId: packageImages.packageId, imageUrl: packageImages.imageUrl, altText: packageImages.altText }).from(packageImages).where(inArray(packageImages.packageId, pk.map((k) => k.id))).orderBy(asc(packageImages.sortOrder), asc(packageImages.createdAt)),
      // Service portfolio = the photographer's approved images in the segment whose slug equals the service slug.
      portfolioFor(tx, p.id, service.slug),
      tx.select({ videoUrls: portfolioSegments.videoUrls }).from(portfolioSegments)
        .where(and(eq(portfolioSegments.photographerId, p.id), eq(portfolioSegments.slug, service.slug))).limit(1),
      // Every published package of this photographer, so a reviewer can pick the service and the package.
      tx
        .select({ id: packages.id, level: packages.level, serviceId: services.id, serviceName: services.name })
        .from(packages)
        .innerJoin(services, eq(services.id, packages.serviceId))
        .where(and(eq(packages.photographerId, p.id), eq(packages.status, "published"), eq(services.status, "active")))
        .orderBy(asc(services.sortOrder), asc(services.name)),
      approvedReviews(tx, p.id, service.id),
    ]);
    const details: PackageDetail[] = LEVELS.flatMap((level) => {
      const k = pk.find((x) => x.level === level);
      return k
        ? [{
            id: k.id, level, name: k.name, basePrice: num(k.basePrice), offerPrice: num(k.offerPrice), shortDescription: k.shortDescription,
            inclusions: (k.inclusions ?? "").split(/\r?\n/).map((l) => l.trim()).filter(Boolean),
            detailedDescription: k.detailedDescription,
            extras: toExtras({
              travelStayIncluded: service.travel ? k.travelStayIncluded : null, locationIncluded: service.location ? k.locationIncluded : null,
              makeupIncluded: service.makeup ? k.makeupIncluded : null, costumeIncluded: service.costume ? k.costumeIncluded : null,
            }),
            facts: toFacts(k),
            images: imgs.filter((i) => i.packageId === k.id).map((i) => ({ url: i.imageUrl, alt: i.altText })),
          }]
        : [];
    });
    // Videos = only this service portfolio's own YouTube links (up to 3), in the order the photographer entered them.
    const videos = (segment?.videoUrls ?? []).flatMap((u) => youtubeId(u) ?? []).slice(0, PORTFOLIO_VIDEOS);
    const reviewTargets: ReviewTarget[] = [];
    for (const r of published) {
      const t = reviewTargets.find((x) => x.serviceId === r.serviceId) ?? reviewTargets[reviewTargets.push({ serviceId: r.serviceId, serviceName: r.serviceName, packages: [] }) - 1];
      t.packages.push({ id: r.id, level: r.level });
    }
    for (const t of reviewTargets) t.packages.sort((a, b) => LEVELS.indexOf(a.level) - LEVELS.indexOf(b.level));
    return { service, packages: details, portfolio, videos, reviews, reviewTargets };
  });
}

// ---------- CMS: blog posts and landing pages (published only: RLS + explicit predicate) ----------

export async function getBlogPosts(page = 1) {
  "use cache";
  pub("public", BLOG_TAG);
  return withAnon(async (tx) => {
    const published = eq(blogPosts.status, "published");
    const [items, [{ total }]] = await Promise.all([
      tx
        .select({ slug: blogPosts.slug, title: blogPosts.title, excerpt: blogPosts.excerpt, image: blogPosts.featuredImageUrl, publishedAt: blogPosts.publishedAt })
        .from(blogPosts)
        .where(published)
        .orderBy(desc(blogPosts.publishedAt), asc(blogPosts.id))
        .limit(PAGE_SIZE)
        .offset(pageOffset(page, PAGE_SIZE)),
      tx.select({ total: count() }).from(blogPosts).where(published),
    ]);
    return { items, total };
  });
}

export async function getBlogPost(slug: string) {
  "use cache";
  pub("blog", blogPostTag(slug));
  return withAnon((tx) => findBlogPost(tx, publishedBlog(slug)));
}

export async function getLandingPage(slug: string) {
  "use cache";
  pub("public", landingTag(slug));
  return withAnon((tx) => findLandingPage(tx, publishedLanding(slug)));
}

/** Eligible packages for a landing page's filters (0 when a filter points at inactive master data). */
export async function countLandingResults(filters: Filters | null) {
  return filters ? (await searchPackages(filters, { limit: 1 })).total : 0;
}