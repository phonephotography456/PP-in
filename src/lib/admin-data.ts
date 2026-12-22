import "server-only";
import { DEFAULT_COPYRIGHT, parseSocial } from "@/lib/footer";
import { and, asc, count, desc, eq, gte, ilike, inArray, like, lt, or, sql, type SQL } from "drizzle-orm";
import type { AnyPgColumn } from "drizzle-orm/pg-core";
import {
  areas, blogPosts, cities, homepageBanners, landingPages, homepageFeaturedItems, homepageSections, packageImages, packages, photographerPhones,
  photographers, photographerServices, portfolioImages, portfolioSegments, serviceReviews, contactMessages,
  services, siteSettings, teamMembers, smartphoneBrands, smartphoneModels, states, photographerCategoryLimits, contactLeads, photographerImpressions,
} from "@/db/schema";
import { effectiveCategory } from "@/lib/category";
import { CATEGORIES } from "@/lib/format";
import { asAdmin } from "@/lib/admin";
import { findBlogPost, findLandingPage } from "@/lib/cms";
import { CONTENT_KEY, FAQ_KEY, PAGE_KEY, parseEdits, parseFaqs } from "@/lib/page-seo";
import { sanitizeDoc } from "@/lib/rich-text";

type PhotographerStatus = (typeof photographers.status.enumValues)[number];
type PackageStatus = (typeof packages.status.enumValues)[number];
type ReviewStatus = (typeof serviceReviews.status.enumValues)[number];
type ImageStatus = (typeof portfolioImages.status.enumValues)[number];

/** Narrow an untrusted query-string value to one of an enum's values. */
export const oneOf = <T extends string>(values: readonly T[], v: unknown): T | undefined =>
  typeof v === "string" && (values as readonly string[]).includes(v) ? (v as T) : undefined;
export const isUuid = (v: unknown): v is string =>
  typeof v === "string" && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(v);

export const PHOTOGRAPHER_STATUSES = photographers.status.enumValues;
export const PACKAGE_STATUSES = packages.status.enumValues;
export const REVIEW_STATUSES = serviceReviews.status.enumValues;
export const IMAGE_STATUSES = portfolioImages.status.enumValues;
export const LEVELS = packages.level.enumValues;

/** Rows per admin list page. 24 fills the 2, 3 and 4 column portfolio grid evenly. */
export const PAGE_SIZE = 24;
/** 1-based page number from a query-string value; anything unusable is page 1. */
export const pageOf = (v: unknown) => {
  const n = Number(Array.isArray(v) ? v[0] : v);
  return Number.isInteger(n) && n >= 1 && n <= 10000 ? n : 1;
};
/** Query window for one page: one extra row tells whether a next page exists, so no count query is needed. */
const win = (page: number) => ({ limit: PAGE_SIZE + 1, offset: (page - 1) * PAGE_SIZE });
const paged = <T>(rows: T[]) => ({ rows: rows.slice(0, PAGE_SIZE), hasNext: rows.length > PAGE_SIZE });

// ---------- Dashboard ----------
export const getDashboard = () =>
  asAdmin(async (tx) => {
    // Independent reads, sent together (pipelined on the transaction's connection) instead of one after another.
    const [byStatus, [pkg], [pendingImages], recent] = await Promise.all([
      tx.select({ status: photographers.status, n: count() }).from(photographers).where(sql`not ${isDraftRow}`).groupBy(photographers.status),
      // Both package KPIs in one scan.
      tx.select({ n: count(), pending: sql<number>`count(*) filter (where ${packages.status} = 'pending_review')::int` }).from(packages),
      tx.select({ n: count() }).from(portfolioImages).where(eq(portfolioImages.status, "pending_review")),
      tx
        .select({
          id: photographers.id, name: photographers.businessName, status: photographers.status,
          createdAt: photographers.createdAt, city: sql<string | null>`coalesce(${cities.name}, ${photographers.otherCity})`, state: states.name,
        })
        .from(photographers)
        .leftJoin(cities, eq(cities.id, photographers.cityId))
        .leftJoin(states, eq(states.id, photographers.stateId))
        .orderBy(desc(photographers.createdAt))
        .limit(8),
    ]);
    const n = (s: PhotographerStatus) => byStatus.find((r) => r.status === s)?.n ?? 0;
    return {
      total: byStatus.reduce((a, r) => a + r.n, 0),
      approved: n("approved"), pending: n("pending"), rejected: n("rejected"), inactive: n("inactive"),
      packages: pkg.n, pendingPackages: pkg.pending, pendingImages: pendingImages.n,
      recent,
    };
  });

// ---------- Photographers ----------
/** Admin photographer list orders. Rows without the date (setup not finished / never approved) go last. */
export const PHOTOGRAPHER_SORTS = {
  submitted: "Latest submitted first",
  approved: "Latest approved first",
  registered: "Latest registered first",
} as const;
const SORT_COLUMN = { submitted: photographers.submittedAt, approved: photographers.approvedAt, registered: photographers.createdAt };

/** An imported photographer waiting for an admin to publish it: listed on Photographer Drafts, not on Photographers. */
const isDraftRow = sql`(${photographers.isDraft} and ${photographers.status} = 'pending')`;

export const getPhotographers = (f: { q?: string; status?: string; sort?: string; page?: number }) =>
  asAdmin(async (tx) => {
    const conds: SQL[] = [sql`not ${isDraftRow}`];
    const status = oneOf(PHOTOGRAPHER_STATUSES, f.status);
    if (status) conds.push(eq(photographers.status, status));
    const q = f.q?.trim().slice(0, 100).replace(/[%_\\]/g, "\\$&");
    if (q) conds.push(or(ilike(photographers.businessName, `%${q}%`), ilike(photographers.email, `%${q}%`), ilike(photographers.phone, `%${q}%`))!);
    // One query: each listed photographer's phones are aggregated in SQL (indexed by photographer_id) instead of a
    // second round trip plus filtering every phone row in JavaScript for every photographer.
    const rows = await tx
      .select({
        id: photographers.id, name: photographers.businessName, status: photographers.status, phone: photographers.phone,
        email: photographers.email, createdAt: photographers.createdAt, submittedAt: photographers.submittedAt, approvedAt: photographers.approvedAt,
        city: sql<string | null>`coalesce(${cities.name}, ${photographers.otherCity})`, state: states.name,
        toReview: sql<boolean>`(${needsAction})`,
        phones: sql<string[]>`array(select b.name || ' ' || m.name from ${photographerPhones} pp
          join ${smartphoneModels} m on m.id = pp.model_id join ${smartphoneBrands} b on b.id = m.brand_id
          where pp.photographer_id = "photographers"."id" order by pp.created_at)`,
      })
      .from(photographers)
      .leftJoin(cities, eq(cities.id, photographers.cityId))
      .leftJoin(states, eq(states.id, photographers.stateId))
      .where(and(...conds))
      .orderBy(sql`${SORT_COLUMN[oneOf(Object.keys(PHOTOGRAPHER_SORTS) as (keyof typeof PHOTOGRAPHER_SORTS)[], f.sort) ?? "submitted"]} desc nulls last`, desc(photographers.createdAt), desc(photographers.id))
      .limit(win(f.page ?? 1).limit).offset(win(f.page ?? 1).offset);
    return paged(rows);
  });

/** Imported drafts, newest first, with how many services and packages each has and how many packages already have a banner. */
export const getDraftPhotographers = (page = 1) =>
  asAdmin(async (tx) => {
    const rows = await tx
      .select({
        id: photographers.id, name: photographers.businessName, email: photographers.email, phone: photographers.phone, createdAt: photographers.createdAt,
        city: sql<string | null>`coalesce(${cities.name}, ${photographers.otherCity})`, state: states.name,
        services: sql<number>`(select count(*)::int from ${photographerServices} ps where ps.photographer_id = "photographers"."id")`,
        packages: sql<number>`(select count(*)::int from ${packages} k where k.photographer_id = "photographers"."id")`,
        ready: sql<number>`(select count(*)::int from ${packages} k where k.photographer_id = "photographers"."id" and exists (select 1 from ${packageImages} i where i.package_id = k.id))`,
      })
      .from(photographers)
      .leftJoin(cities, eq(cities.id, photographers.cityId))
      .leftJoin(states, eq(states.id, photographers.stateId))
      .where(isDraftRow)
      .orderBy(desc(photographers.createdAt), desc(photographers.id))
      .limit(win(page).limit).offset(win(page).offset);
    return paged(rows);
  });

export const getPhotographerDetail = (id: string) =>
  asAdmin(async (tx) => {
    const [p] = await tx.select().from(photographers).where(eq(photographers.id, id)).limit(1);
    if (!p) return null;
    const [area] = p.areaId ? await tx.select({ name: areas.name }).from(areas).where(eq(areas.id, p.areaId)) : [];
    const [svc, phones, pkgs, pkgImgs, segs, images, stateRows, cityRows, allModels] = await Promise.all([
      tx.select({ name: services.name }).from(photographerServices).innerJoin(services, eq(services.id, photographerServices.serviceId)).where(eq(photographerServices.photographerId, id)),
      tx.select({ modelId: smartphoneModels.id, model: smartphoneModels.name, brand: smartphoneBrands.name }).from(photographerPhones)
        .innerJoin(smartphoneModels, eq(smartphoneModels.id, photographerPhones.modelId))
        .innerJoin(smartphoneBrands, eq(smartphoneBrands.id, smartphoneModels.brandId))
        .where(eq(photographerPhones.photographerId, id)),
      tx.select({
        id: packages.id, name: packages.name, level: packages.level, status: packages.status, basePrice: packages.basePrice, offerPrice: packages.offerPrice, service: services.name,
        shortDescription: packages.shortDescription, inclusions: packages.inclusions, detailedDescription: packages.detailedDescription, youtubeUrl: packages.youtubeUrl,
        reelsCount: packages.reelsCount, editedPhotosCount: packages.editedPhotosCount, deliveryDays: packages.deliveryDays,
        travelStay: packages.travelStayIncluded, location: packages.locationIncluded, makeup: packages.makeupIncluded, costume: packages.costumeIncluded,
      }).from(packages)
        .innerJoin(services, eq(services.id, packages.serviceId)).where(eq(packages.photographerId, id)).orderBy(asc(services.name), asc(packages.level)),
      tx.select({ packageId: packageImages.packageId, url: packageImages.imageUrl, alt: packageImages.altText }).from(packageImages)
        .innerJoin(packages, eq(packages.id, packageImages.packageId)).where(eq(packages.photographerId, id)).orderBy(asc(packageImages.sortOrder)),
      // Every portfolio image the photographer uploaded, any status, so the admin sees exactly what will go live.
      tx.select({ segmentId: portfolioSegments.id, segment: portfolioSegments.name, videoUrls: portfolioSegments.videoUrls, imageId: portfolioImages.id, url: portfolioImages.imageUrl, alt: portfolioImages.altText, status: portfolioImages.status })
        .from(portfolioSegments)
        .leftJoin(portfolioImages, eq(portfolioImages.segmentId, portfolioSegments.id))
        .where(eq(portfolioSegments.photographerId, id))
        .orderBy(asc(portfolioSegments.sortOrder), asc(portfolioSegments.name), asc(portfolioImages.sortOrder)),
      tx.select({ status: portfolioImages.status, n: count() }).from(portfolioImages)
        .innerJoin(portfolioSegments, eq(portfolioSegments.id, portfolioImages.segmentId))
        .where(eq(portfolioSegments.photographerId, id)).groupBy(portfolioImages.status),
      // Location pickers for the admin edit form (only admins change a photographer's state / city after setup).
      tx.select({ id: states.id, name: states.name, active: states.isActive }).from(states).orderBy(asc(states.sortOrder), asc(states.name)),
      tx.select({ id: cities.id, stateId: cities.stateId, name: cities.name, active: cities.isActive }).from(cities).orderBy(asc(cities.sortOrder), asc(cities.name)),
      // Smartphone picker for the admin edit form.
      tx.select({ id: smartphoneModels.id, name: smartphoneModels.name, brand: smartphoneBrands.name, active: sql<boolean>`${smartphoneModels.status} = 'active' and ${smartphoneBrands.status} = 'active'` })
        .from(smartphoneModels).innerJoin(smartphoneBrands, eq(smartphoneBrands.id, smartphoneModels.brandId))
        .orderBy(asc(smartphoneBrands.sortOrder), asc(smartphoneBrands.name), asc(smartphoneModels.sortOrder), asc(smartphoneModels.name)),
    ]);
    const portfolio = new Map<string, { id: string; name: string; videoUrls: string[]; images: { id: string; url: string; alt: string | null; status: ImageStatus }[] }>();
    for (const r of segs) {
      const seg = portfolio.get(r.segmentId) ?? { id: r.segmentId, name: r.segment, videoUrls: r.videoUrls, images: [] };
      if (r.imageId && r.url && r.status) seg.images.push({ id: r.imageId, url: r.url, alt: r.alt, status: r.status });
      portfolio.set(r.segmentId, seg);
    }
    return {
      p, areaName: area?.name ?? null, services: svc.map((s) => s.name), phones: phones.map((x) => `${x.brand} ${x.model}`),
      packages: pkgs.map((k) => ({ ...k, images: pkgImgs.filter((i) => i.packageId === k.id) })),
      portfolio: [...portfolio.values()], images, states: stateRows, cities: cityRows,
      models: allModels, selectedModelIds: new Set(phones.map((x) => x.modelId)),
    };
  });

export const getReviews = (f: { photographerId?: string; serviceId?: string; status?: string; page?: number }) =>
  asAdmin(async (tx) => {
    const conds: SQL[] = [];
    if (isUuid(f.photographerId)) conds.push(eq(serviceReviews.photographerId, f.photographerId));
    if (isUuid(f.serviceId)) conds.push(eq(serviceReviews.serviceId, f.serviceId));
    const status = oneOf(REVIEW_STATUSES, f.status);
    if (status) conds.push(eq(serviceReviews.status, status));
    const { rows, hasNext } = paged(await tx
      .select({
        id: serviceReviews.id, rating: serviceReviews.rating, title: serviceReviews.title, text: serviceReviews.reviewText,
        status: serviceReviews.status, submittedAt: serviceReviews.submittedAt, reviewerUserId: serviceReviews.reviewerUserId,
        reviewerName: serviceReviews.reviewerName, reviewedAt: serviceReviews.reviewedAt, replyText: serviceReviews.replyText,
        photographer: photographers.businessName, service: services.name, level: packages.level,
      })
      .from(serviceReviews)
      .innerJoin(photographers, eq(photographers.id, serviceReviews.photographerId))
      .innerJoin(services, eq(services.id, serviceReviews.serviceId))
      .leftJoin(packages, eq(packages.id, serviceReviews.packageId))
      .where(and(...conds))
      .orderBy(desc(serviceReviews.submittedAt), desc(serviceReviews.id))
      .limit(win(f.page ?? 1).limit).offset(win(f.page ?? 1).offset));
    // auth.users is not readable by `authenticated`; this admin-only SQL function returns the emails.
    const ids = [...new Set(rows.map((r) => r.reviewerUserId))];
    const emails = ids.length
      ? await tx.execute<{ id: string; email: string }>(sql`select id, email from public.admin_reviewer_emails(array[${sql.join(ids.map((i) => sql`${i}::uuid`), sql`, `)}])`)
      : [];
    const emailOf = new Map(Array.from(emails, (e) => [e.id, e.email]));
    return { rows: rows.map((r) => ({ ...r, reviewerEmail: emailOf.get(r.reviewerUserId) ?? null })), hasNext };
  });

/** Matches shown by a photographer picker at once; typing narrows them. */
const PICKER_SIZE = 20;
/** Text for ILIKE: wildcards typed by the user are literal. */
const contains = (q: string) => `%${q.trim().slice(0, 100).replace(/[%_\\]/g, "\\$&")}%`;

/** Name search behind the photographer pickers: every photographer is reachable, none are loaded in bulk. */
export const searchPhotographers = (q: string, approvedOnly: boolean) =>
  asAdmin(async (tx) => {
    const rows = await tx.select({ id: photographers.id, name: photographers.businessName }).from(photographers)
      .where(and(q.trim() ? ilike(photographers.businessName, contains(q)) : undefined, approvedOnly ? eq(photographers.status, "approved") : undefined))
      .orderBy(asc(photographers.businessName), asc(photographers.id)).limit(PICKER_SIZE + 1);
    return { options: rows.slice(0, PICKER_SIZE), more: rows.length > PICKER_SIZE };
  });

/** The currently chosen photographer of a picker (its name, for the first render). */
export const getPhotographerName = async (id: string | undefined) =>
  isUuid(id) ? asAdmin(async (tx) => (await tx.select({ id: photographers.id, name: photographers.businessName }).from(photographers).where(eq(photographers.id, id)))[0] ?? null) : null;

export const getServiceOptions = () =>
  asAdmin((tx) => tx.select({ id: services.id, name: services.name }).from(services).orderBy(asc(services.sortOrder), asc(services.name)));

// ---------- Master data ----------
export const getMasterData = () =>
  asAdmin(async (tx) => {
    // Usage counts: one grouped aggregate per table, joined once, instead of a counting subquery per row.
    const pkgUses = countBy(tx, packages.serviceId, "pkg_uses");
    const svcUses = countBy(tx, photographerServices.serviceId, "svc_uses");
    const modelCount = countBy(tx, smartphoneModels.brandId, "model_count");
    const phoneUses = countBy(tx, photographerPhones.modelId, "phone_uses");
    const [svc, brands, models] = await Promise.all([
      tx.select({ ...serviceCols(), uses: sql<number>`(coalesce(${pkgUses.n}, 0) + coalesce(${svcUses.n}, 0))::int` })
        .from(services)
        .leftJoin(pkgUses, eq(pkgUses.key, services.id))
        .leftJoin(svcUses, eq(svcUses.key, services.id))
        .orderBy(asc(services.sortOrder), asc(services.name)),
      tx.select({ id: smartphoneBrands.id, name: smartphoneBrands.name, status: smartphoneBrands.status, sortOrder: smartphoneBrands.sortOrder,
        models: sql<number>`coalesce(${modelCount.n}, 0)::int` })
        .from(smartphoneBrands)
        .leftJoin(modelCount, eq(modelCount.key, smartphoneBrands.id))
        .orderBy(asc(smartphoneBrands.sortOrder), asc(smartphoneBrands.name)),
      tx.select({ id: smartphoneModels.id, name: smartphoneModels.name, status: smartphoneModels.status, sortOrder: smartphoneModels.sortOrder,
        brandId: smartphoneModels.brandId, brand: smartphoneBrands.name, uses: sql<number>`coalesce(${phoneUses.n}, 0)::int` })
        .from(smartphoneModels).innerJoin(smartphoneBrands, eq(smartphoneBrands.id, smartphoneModels.brandId))
        .leftJoin(phoneUses, eq(phoneUses.key, smartphoneModels.id))
        .orderBy(asc(smartphoneBrands.name), asc(smartphoneModels.sortOrder), asc(smartphoneModels.name)),
    ]);
    return { services: svc, brands, models };
  });

type AdminTx = Parameters<Parameters<typeof asAdmin>[0]>[0];
/** `select <col> as key, count(*) as n from <table> group by <col>` as a joinable subquery. */
const countBy = (tx: AdminTx, col: AnyPgColumn, alias: string) =>
  // Column aliases are prefixed with the subquery alias: drizzle references them unqualified, so two joined counts
  // must not both expose "key" / "n".
  tx.select({ key: sql<string>`${col}`.as(`${alias}_key`), n: sql<number>`count(*)::int`.as(`${alias}_n`) }).from(col.table).groupBy(col).as(alias);
const serviceCols = () => ({ id: services.id, name: services.name, description: services.description, status: services.status, sortOrder: services.sortOrder,
  travelStayEnabled: services.travelStayEnabled, locationEnabled: services.locationEnabled, makeupEnabled: services.makeupEnabled, costumeEnabled: services.costumeEnabled, showOnHome: services.showOnHome,
  bannerImageUrl: services.bannerImageUrl, heading: services.heading });

// ---------- Locations ----------
/**
 * Admin > Locations. Loads only what is shown: active states with their active cities. `inactive` adds the inactive states,
 * `openState` adds all (inactive) cities of that one state. Counts of the rest come from one grouped query.
 */
export const getLocations = ({ inactive = false, openState }: { inactive?: boolean; openState?: string } = {}) =>
  asAdmin(async (tx) => {
    const cityUses = countBy(tx, photographers.cityId, "city_uses");
    const st = await tx.select().from(states).where(inactive ? undefined : eq(states.isActive, true)).orderBy(asc(states.sortOrder), asc(states.name));
    const stateIds = st.map((s) => s.id);
    const [ct, stateUses, totals, [hidden]] = await Promise.all([
      tx.select({
        id: cities.id, stateId: cities.stateId, name: cities.name, isActive: cities.isActive, sortOrder: cities.sortOrder,
        bannerImageUrl: cities.bannerImageUrl, heading: cities.heading, description: cities.description,
        uses: sql<number>`coalesce(${cityUses.n}, 0)::int`,
        areaCount: sql<number>`(select count(*) from ${areas} a where a.city_id = ${cities.id})::int`,
      }).from(cities).leftJoin(cityUses, eq(cityUses.key, cities.id))
        .where(and(stateIds.length ? inArray(cities.stateId, stateIds) : sql`false`, or(eq(cities.isActive, true), openState ? eq(cities.stateId, openState) : undefined)))
        .orderBy(asc(cities.sortOrder), asc(cities.name)),
      tx.select({ id: photographers.stateId, n: count() }).from(photographers).groupBy(photographers.stateId),
      tx.select({ stateId: cities.stateId, total: count(), enabled: sql<number>`(count(*) filter (where ${cities.isActive}))::int` }).from(cities).groupBy(cities.stateId),
      tx.select({ n: count() }).from(states).where(eq(states.isActive, false)),
    ]);
    const usesOf = new Map(stateUses.map((u) => [u.id, u.n]));
    const totalOf = new Map(totals.map((t) => [t.stateId, t]));
    const citiesOf = Map.groupBy(ct, (c) => c.stateId);
    return {
      inactiveStates: hidden.n,
      states: st.map((s) => {
        const loaded = citiesOf.get(s.id) ?? [];
        const t = totalOf.get(s.id);
        return { ...s, uses: usesOf.get(s.id) ?? 0, cities: loaded, cityTotal: t?.total ?? 0, cityEnabled: t?.enabled ?? 0, hiddenCities: (t?.total ?? 0) - loaded.length };
      }),
    };
  });

// ---------- Areas of one city (Admin > Locations > Areas) ----------
export const AREA_PAGE = 100;
export const getCityAreas = (cityId: string, q?: string) =>
  asAdmin(async (tx) => {
    const [city] = await tx.select({ id: cities.id, name: cities.name, stateName: states.name, isActive: cities.isActive }).from(cities).innerJoin(states, eq(states.id, cities.stateId)).where(eq(cities.id, cityId));
    if (!city) return null;
    const term = q?.trim().slice(0, 80);
    const like = term ? `%${term.replace(/[\\%_]/g, "\\$&")}%` : null;
    const where = and(eq(areas.cityId, cityId), like ? or(ilike(areas.name, like), ilike(areas.pincode, like)) : undefined);
    const [rows, [total]] = await Promise.all([
      tx.select({ id: areas.id, name: areas.name, pincode: areas.pincode, uses: sql<number>`(select count(*) from ${photographers} p where p.area_id = ${areas.id})::int` })
        .from(areas).where(where).orderBy(asc(areas.name)).limit(AREA_PAGE),
      tx.select({ n: count() }).from(areas).where(where),
    ]);
    return { city, rows, total: total.n };
  });

// ---------- Packages ----------
export const PRICE_BUCKETS = { under5k: "Under ₹5,000", mid: "₹5,000 – ₹15,000", over15k: "₹15,000+" } as const;

export const getPackages = (f: { photographerId?: string; serviceId?: string; level?: string; price?: string; status?: string; page?: number }) =>
  asAdmin(async (tx) => {
    const conds: SQL[] = [];
    if (isUuid(f.photographerId)) conds.push(eq(packages.photographerId, f.photographerId));
    if (isUuid(f.serviceId)) conds.push(eq(packages.serviceId, f.serviceId));
    const level = oneOf(LEVELS, f.level);
    if (level) conds.push(eq(packages.level, level));
    const status = oneOf(PACKAGE_STATUSES, f.status);
    if (status) conds.push(eq(packages.status, status));
    if (f.price === "under5k") conds.push(lt(packages.offerPrice, "5000"));
    if (f.price === "mid") conds.push(and(gte(packages.offerPrice, "5000"), lt(packages.offerPrice, "15000"))!);
    if (f.price === "over15k") conds.push(gte(packages.offerPrice, "15000"));
    const rows = await tx
      .select({
        id: packages.id, name: packages.name, level: packages.level, basePrice: packages.basePrice, offerPrice: packages.offerPrice, status: packages.status,
        photographer: photographers.businessName, service: services.name,
        // Counted for the listed rows only, not aggregated over every package image in the table.
        images: sql<number>`(select count(*)::int from ${packageImages} where ${packageImages.packageId} = "packages"."id")`,
      })
      .from(packages)
      .innerJoin(photographers, eq(photographers.id, packages.photographerId))
      .innerJoin(services, eq(services.id, packages.serviceId))
      .where(and(...conds))
      // pending first so moderation work is on top
      .orderBy(sql`(${packages.status} = 'pending_review') desc`, desc(packages.updatedAt), desc(packages.id))
      .limit(win(f.page ?? 1).limit).offset(win(f.page ?? 1).offset);
    return paged(rows);
  });

// ---------- Portfolio ----------
export const getPortfolioImages = (f: { status?: string; page?: number }) =>
  asAdmin(async (tx) => {
    const status = oneOf(IMAGE_STATUSES, f.status);
    const rows = await tx
      .select({
        id: portfolioImages.id, url: portfolioImages.imageUrl, alt: portfolioImages.altText, status: portfolioImages.status,
        segment: portfolioSegments.name, photographer: photographers.businessName,
      })
      .from(portfolioImages)
      .innerJoin(portfolioSegments, eq(portfolioSegments.id, portfolioImages.segmentId))
      .innerJoin(photographers, eq(photographers.id, portfolioSegments.photographerId))
      .where(status ? eq(portfolioImages.status, status) : undefined)
      .orderBy(desc(portfolioImages.updatedAt), desc(portfolioImages.id))
      .limit(win(f.page ?? 1).limit).offset(win(f.page ?? 1).offset);
    return paged(rows);
  });

// ---------- Homepage ----------
export const getHomepage = () =>
  asAdmin(async (tx) => {
    const [banners, featured, sections, serviceList, stateRows, cityRows, settings] = await Promise.all([
      tx.select().from(homepageBanners).orderBy(asc(homepageBanners.sortOrder), desc(homepageBanners.createdAt)),
      tx
        .select({
          id: homepageFeaturedItems.id, photographerId: homepageFeaturedItems.photographerId, title: homepageFeaturedItems.title,
          sortOrder: homepageFeaturedItems.sortOrder, isActive: homepageFeaturedItems.isActive, name: photographers.businessName,
        })
        .from(homepageFeaturedItems)
        .leftJoin(photographers, eq(photographers.id, homepageFeaturedItems.photographerId))
        .orderBy(asc(homepageFeaturedItems.sortOrder), asc(homepageFeaturedItems.createdAt)),
      tx.select().from(homepageSections),
      tx.select({ id: services.id, name: services.name, status: services.status, showOnHome: services.showOnHome })
        .from(services).orderBy(asc(services.sortOrder), asc(services.name)),
      tx.select({ id: states.id, name: states.name, imageUrl: states.imageUrl }).from(states)
        .where(eq(states.isActive, true)).orderBy(asc(states.sortOrder), asc(states.name)),
      tx.select({ id: cities.id, stateId: cities.stateId, name: cities.name, imageUrl: cities.imageUrl })
        .from(cities).innerJoin(states, eq(states.id, cities.stateId)).where(and(eq(cities.isActive, true), eq(states.isActive, true)))
        .orderBy(asc(cities.sortOrder), asc(cities.name)),
      tx.select().from(siteSettings),
    ]);
    const locations = { states: stateRows, cities: cityRows };
    const setting = (k: string) => settings.find((r) => r.key === k)?.value ?? "";
    const branding = { logoUrl: setting("logo_url"), faviconUrl: setting("favicon_url"), copyright: setting("footer_copyright") || DEFAULT_COPYRIGHT, social: parseSocial(setting("footer_social") || null) };
    return { banners, featured, sections, serviceList, locations, branding };
  });

// ---------- Page Details ----------
export const getPageDetails = () =>
  asAdmin(async (tx) => {
    const [rows, serviceList, stateList, cityList, contentRows, faqRows] = await Promise.all([
      tx.select({ key: siteSettings.key, value: siteSettings.value }).from(siteSettings).where(like(siteSettings.key, `${PAGE_KEY}%`)),
      tx.select({ slug: services.slug, name: services.name }).from(services).where(eq(services.status, "active")),
      tx.select({ slug: states.slug, name: states.name }).from(states),
      tx.select({ slug: cities.slug, state: states.slug, name: cities.name }).from(cities).innerJoin(states, eq(states.id, cities.stateId)),
      tx.select({ key: siteSettings.key }).from(siteSettings).where(like(siteSettings.key, `${CONTENT_KEY}%`)),
      tx.select({ key: siteSettings.key }).from(siteSettings).where(like(siteSettings.key, `${FAQ_KEY}%`)),
    ]);
    return { written: new Set(contentRows.map((r) => r.key.slice(CONTENT_KEY.length))), faqs: new Set(faqRows.map((r) => r.key.slice(FAQ_KEY.length))), edits: new Map(rows.map((r) => [r.key.slice(PAGE_KEY.length), parseEdits(r.value)])), serviceList, stateList, cityList };
  });

/** The stored written content of one page, or null. */
export const getPageContent = (path: string) =>
  asAdmin(async (tx) => {
    const [row] = await tx.select({ value: siteSettings.value }).from(siteSettings).where(eq(siteSettings.key, CONTENT_KEY + path));
    return row ? sanitizeDoc(row.value) : null;
  });

/** The stored FAQs of one page. */
export const getPageFaqs = (path: string) =>
  asAdmin(async (tx) => {
    const [row] = await tx.select({ value: siteSettings.value }).from(siteSettings).where(eq(siteSettings.key, FAQ_KEY + path));
    return parseFaqs(row?.value);
  });

// ---------- Content (CMS) ----------
export const getBlogList = (page = 1) =>
  asAdmin(async (tx) => paged(await tx
    .select({ id: blogPosts.id, title: blogPosts.title, slug: blogPosts.slug, status: blogPosts.status, isIndexable: blogPosts.isIndexable, updatedAt: blogPosts.updatedAt })
    .from(blogPosts)
    .orderBy(desc(blogPosts.updatedAt), desc(blogPosts.id))
    .limit(win(page).limit).offset(win(page).offset)));

/** All team members (active or not) for the admin Team page. */
export const getTeam = () =>
  asAdmin((tx) => tx.select().from(teamMembers).orderBy(asc(teamMembers.sortOrder), asc(teamMembers.name)));

/** Active members for the author / reviewer pickers of the blog form. */
export const getTeamOptions = () =>
  asAdmin((tx) => tx.select({ id: teamMembers.id, name: teamMembers.name, role: teamMembers.role }).from(teamMembers)
    .where(eq(teamMembers.isActive, true)).orderBy(asc(teamMembers.sortOrder), asc(teamMembers.name)));

// ---------- Contact messages ----------
export const getContactMessages = (page = 1) =>
  asAdmin(async (tx) => paged(await tx.select().from(contactMessages).orderBy(desc(contactMessages.createdAt), desc(contactMessages.id))
    .limit(win(page).limit).offset(win(page).offset)));

/** Unread contact messages, for the admin nav badge and the page header. */
export const getNewContactCount = () =>
  asAdmin(async (tx) => (await tx.select({ n: count() }).from(contactMessages).where(eq(contactMessages.isRead, false)))[0].n);

/** Photographers with something to review: a finished sign-up, or a package or portfolio image in review. Customer reviews publish without moderation. */
const needsAction = sql`(${photographers.status} = 'pending' and ${photographers.onboardingCompleted})
  or exists (select 1 from ${packages} where ${packages.photographerId} = ${photographers.id} and ${packages.status} = 'pending_review')
  or exists (select 1 from ${portfolioSegments} join ${portfolioImages} on ${portfolioImages.segmentId} = ${portfolioSegments.id}
    where ${portfolioSegments.photographerId} = ${photographers.id} and ${portfolioImages.status} = 'pending_review')`;

/** Work waiting for an admin, per nav item (one query). Photographers = how many photographers need action (everything of theirs is on their page). */
export const getAdminBadges = () =>
  asAdmin(async (tx) => {
    // Runs on every admin page. Same set as needsAction, built from the pending rows (status indexes) instead of
    // testing every photographer for them.
    const [row] = await tx.execute<{ photographers: number; contact: number }>(sql`select
      (select count(*) from (
        select ${photographers.id} from ${photographers} where ${photographers.status} = 'pending' and ${photographers.onboardingCompleted}
        union select ${packages.photographerId} from ${packages} where ${packages.status} = 'pending_review'
        union select ${portfolioSegments.photographerId} from ${portfolioSegments} join ${portfolioImages} on ${portfolioImages.segmentId} = ${portfolioSegments.id}
          where ${portfolioImages.status} = 'pending_review'
      ) waiting)::int as photographers,
      (select count(*) from ${contactMessages} where not ${contactMessages.isRead})::int as contact`);
    return row;
  });

export const getBlogForEdit =(id: string) => asAdmin((tx) => findBlogPost(tx, eq(blogPosts.id, id)));

export const getLandingList = (page = 1) =>
  asAdmin(async (tx) => paged(await tx
    .select({ id: landingPages.id, name: landingPages.name, slug: landingPages.slug, status: landingPages.status, isIndexable: landingPages.isIndexable, updatedAt: landingPages.updatedAt })
    .from(landingPages)
    .orderBy(desc(landingPages.updatedAt), desc(landingPages.id))
    .limit(win(page).limit).offset(win(page).offset)));

export const getLandingForEdit = (id: string) => asAdmin((tx) => findLandingPage(tx, eq(landingPages.id, id)));

/** Existing master data for the landing page filter pickers (inactive rows are labelled, so a saved choice is never lost). */
export const getLandingOptions = () =>
  asAdmin(async (tx) => {
    const [svc, st, ci, br, mo] = await Promise.all([
      tx.select({ id: services.id, name: services.name, active: sql<boolean>`${services.status} = 'active'` }).from(services).orderBy(asc(services.sortOrder), asc(services.name)),
      tx.select({ id: states.id, name: states.name, active: states.isActive }).from(states).orderBy(asc(states.sortOrder), asc(states.name)),
      tx.select({ id: cities.id, stateId: cities.stateId, name: cities.name, active: cities.isActive }).from(cities).orderBy(asc(cities.sortOrder), asc(cities.name)),
      tx.select({ id: smartphoneBrands.id, name: smartphoneBrands.name, active: sql<boolean>`${smartphoneBrands.status} = 'active'` }).from(smartphoneBrands).orderBy(asc(smartphoneBrands.sortOrder), asc(smartphoneBrands.name)),
      tx.select({ id: smartphoneModels.id, brandId: smartphoneModels.brandId, name: smartphoneModels.name, active: sql<boolean>`${smartphoneModels.status} = 'active'` }).from(smartphoneModels).orderBy(asc(smartphoneModels.sortOrder), asc(smartphoneModels.name)),
    ]);
    return { services: svc, states: st, cities: ci, brands: br, models: mo };
  });
export type LandingOptions = Awaited<ReturnType<typeof getLandingOptions>>;

/** Categorisation page: the service limit per category and every photographer with their category and service count. */
export const getCategorisation = (f: { q?: string; page?: number } = {}) =>
  asAdmin(async (tx) => {
    const [limits, found] = await Promise.all([
      tx.select().from(photographerCategoryLimits),
      tx.select({
        id: photographers.id, name: photographers.businessName, slug: photographers.slug, status: photographers.status,
        category: effectiveCategory, newUntil: photographers.newUntil, stored: photographers.category,
        services: sql<number>`(select count(*)::int from ${photographerServices} where ${photographerServices.photographerId} = "photographers"."id")`,
      }).from(photographers).where(f.q?.trim() ? ilike(photographers.businessName, contains(f.q)) : undefined)
        .orderBy(asc(photographers.businessName), asc(photographers.id)).limit(win(f.page ?? 1).limit).offset(win(f.page ?? 1).offset),
    ]);
    const limitOf = Object.fromEntries(CATEGORIES.map((c) => [c, limits.find((l) => l.category === c)?.maxServices ?? null]));
    return { limitOf, ...paged(found) };
  });

/** Lead count periods (Service count page and the photographer Analytics tab). Unknown values mean all time. */
export const LEAD_PERIODS = { all: "All time", "30d": "Last 30 days", "7d": "Last 7 days" } as const;
export type LeadPeriod = keyof typeof LEAD_PERIODS;
export const leadPeriod = (v: string | undefined): LeadPeriod => (v && Object.hasOwn(LEAD_PERIODS, v) ? (v as LeadPeriod) : "all");
const leadsSince = (period: LeadPeriod) =>
  period === "all" ? undefined : gte(contactLeads.createdAt, new Date(Date.now() - (period === "7d" ? 7 : 30) * 86_400_000));
type LeadCounts = { whatsapp: number; call: number };
const noLeads = (): LeadCounts => ({ whatsapp: 0, call: 0 });

export type ServiceCountFilters = { q?: string; category?: string; serviceId?: string; stateId?: string; cityId?: string; period: LeadPeriod; page?: number };

/**
 * Service count page: approved photographers with each service that has published packages (and how many of the three
 * levels are published), their category limit, Call / WhatsApp leads in the period, join date, and last update
 * (profile or any of their packages).
 */
export const getServiceCounts = (f: ServiceCountFilters) =>
  asAdmin(async (tx) => {
    const where = and(
      eq(photographers.status, "approved"),
      f.q ? ilike(photographers.businessName, contains(f.q)) : undefined,
      f.category && (CATEGORIES as readonly string[]).includes(f.category) ? sql`${effectiveCategory} = ${f.category}` : undefined,
      isUuid(f.stateId) ? eq(photographers.stateId, f.stateId as string) : undefined,
      isUuid(f.cityId) ? eq(photographers.cityId, f.cityId as string) : undefined,
      isUuid(f.serviceId)
        ? sql`exists (select 1 from ${packages} where ${packages.photographerId} = ${photographers.id} and ${packages.serviceId} = ${f.serviceId} and ${packages.status} = 'published')`
        : undefined,
    );
    const [limits, found] = await Promise.all([
      tx.select().from(photographerCategoryLimits),
      tx.select({
        id: photographers.id, name: photographers.businessName, category: effectiveCategory, joined: photographers.createdAt,
        updated: sql<Date>`greatest(${photographers.updatedAt}, (select max(${packages.updatedAt}) from ${packages} where ${packages.photographerId} = "photographers"."id"))`.mapWith(photographers.updatedAt),
      }).from(photographers).where(where).orderBy(asc(photographers.businessName), asc(photographers.id))
        .limit(win(f.page ?? 1).limit).offset(win(f.page ?? 1).offset),
    ]);
    const { rows, hasNext } = paged(found);
    // Packages and leads of the listed photographers only.
    const ids = rows.map((r) => r.id);
    const [published, leads] = ids.length ? await Promise.all([
      tx.select({ photographerId: packages.photographerId, service: services.name, n: count() })
        .from(packages).innerJoin(services, eq(services.id, packages.serviceId))
        .where(and(eq(packages.status, "published"), inArray(packages.photographerId, ids))).groupBy(packages.photographerId, services.name).orderBy(asc(services.name)),
      tx.select({ photographerId: contactLeads.photographerId, channel: contactLeads.channel, n: count() })
        .from(contactLeads).where(and(inArray(contactLeads.photographerId, ids), leadsSince(f.period))).groupBy(contactLeads.photographerId, contactLeads.channel),
    ]) : [[], []];
    const limitOf = Object.fromEntries(CATEGORIES.map((c) => [c, limits.find((l) => l.category === c)?.maxServices ?? null]));
    const byPhotographer = Map.groupBy(published, (s) => s.photographerId);
    const leadsOf = new Map<string, LeadCounts>();
    for (const l of leads) {
      const c = leadsOf.get(l.photographerId) ?? noLeads();
      c[l.channel] = l.n;
      leadsOf.set(l.photographerId, c);
    }
    return { rows: rows.map((p) => ({ ...p, limit: limitOf[p.category], services: byPhotographer.get(p.id) ?? [], leads: leadsOf.get(p.id) ?? noLeads() })), hasNext };
  });

/**
 * Analytics tab of one photographer: every package grouped by service with its Call / WhatsApp leads in the period.
 * Leads keep their service and level after a package is deleted, so those show as a deleted package; leads from the
 * profile header or a listing card (no package) are `general`.
 */
export const getPhotographerAnalytics = (photographerId: string, period: LeadPeriod) =>
  asAdmin(async (tx) => {
    const [pkgs, leads] = await Promise.all([
      tx.select({ id: packages.id, serviceId: packages.serviceId, service: services.name, level: packages.level, status: packages.status, basePrice: packages.basePrice, offerPrice: packages.offerPrice })
        .from(packages).innerJoin(services, eq(services.id, packages.serviceId))
        .where(eq(packages.photographerId, photographerId)).orderBy(asc(services.name)),
      tx.select({ serviceId: contactLeads.serviceId, service: services.name, level: contactLeads.level, channel: contactLeads.channel, n: count() })
        .from(contactLeads).leftJoin(services, eq(services.id, contactLeads.serviceId))
        .where(and(eq(contactLeads.photographerId, photographerId), leadsSince(period)))
        .groupBy(contactLeads.serviceId, services.name, contactLeads.level, contactLeads.channel),
    ]);
    const general = noLeads();
    const total = noLeads();
    const cards = new Map<string, { service: string; level: string; pkg: (typeof pkgs)[number] | null; leads: LeadCounts }>();
    const keyOf = (serviceId: string, level: string) => `${serviceId}|${level}`;
    for (const k of pkgs) cards.set(keyOf(k.serviceId, k.level), { service: k.service, level: k.level, pkg: k, leads: noLeads() });
    for (const l of leads) {
      total[l.channel] += l.n;
      if (!l.serviceId || !l.level) { general[l.channel] += l.n; continue; }
      const key = keyOf(l.serviceId, l.level);
      const card = cards.get(key) ?? { service: l.service ?? "Removed service", level: l.level, pkg: null, leads: noLeads() };
      card.leads[l.channel] += l.n;
      cards.set(key, card);
    }
    const order = ["basic", "standard", "premium"];
    const grouped = [...Map.groupBy(cards.values(), (c) => c.service)]
      .map(([service, list]) => ({ service, cards: list.sort((a, b) => order.indexOf(a.level) - order.indexOf(b.level)) }))
      .sort((a, b) => a.service.localeCompare(b.service));
    return { services: grouped, general, total };
  });

export type { PhotographerStatus, PackageStatus, ReviewStatus, ImageStatus };

/** Ranking screen: rules, sponsored placements, choices for a new one, and the current top packages. */
export async function getRanking(page = 1) {
  return asAdmin(async (tx) => {
    const rules = await tx.execute<{ key: string; priority: number; enabled: boolean }>(sql`select key, priority, enabled from ranking_rules order by priority, key`);
    const placements = await tx.execute<{ id: string; photographer: string; service: string | null; priority: number; starts_at: string; ends_at: string }>(sql`
      select sp.id, p.business_name as photographer, s.name as service, sp.priority, sp.starts_at, sp.ends_at
      from sponsored_placements sp join photographers p on p.id = sp.photographer_id left join services s on s.id = sp.service_id
      order by sp.ends_at desc, sp.id limit ${win(page).limit} offset ${win(page).offset}`);
    const serviceList = await tx.execute<{ id: string; name: string }>(sql`select id, name from services where status = 'active' order by sort_order, name`);
    const picked = await tx.execute<{ id: string; position: number; photographer: string; service: string; level: string; category: string; price: string }>(sql`
      select k.id, r.position, p.business_name as photographer, s.name as service, k.level, public.effective_photographer_category(p.category, p.new_until) as category, k.offer_price as price
      from package_rank r join packages k on k.id = r.package_id join photographers p on p.id = k.photographer_id join services s on s.id = k.service_id
      where k.status = 'published' and p.status = 'approved' and s.status = 'active'
      order by r.position limit 20`);
    // The rating of these 20 from the signals view in one query: asked row by row, it re-aggregated every review each time.
    const ratings = picked.length
      ? await tx.execute<{ id: string; rating: string }>(sql`select package_id as id, round(value, 2) as rating from package_rank_signals
          where key = 'rating' and package_id in (${sql.join(picked.map((t) => sql`${t.id}::uuid`), sql`, `)})`)
      : [];
    const ratingOf = new Map(Array.from(ratings, (r) => [r.id, r.rating]));
    const top = Array.from(picked, (t) => ({ ...t, rating: ratingOf.get(t.id) ?? "" }));
    const { rows: listed, hasNext } = paged([...placements]);
    return { rules: [...rules], placements: listed, hasNext, services: [...serviceList], top };
  });
}

export const ANALYTICS_SORTS = { total: "Total", impressions: "Impressions", calls: "Calls", messages: "Messages", name: "Name (A–Z)" } as const;
export type AnalyticsSort = keyof typeof ANALYTICS_SORTS;
export const analyticsSort = (v: string | undefined): AnalyticsSort => (v && Object.hasOwn(ANALYTICS_SORTS, v) ? (v as AnalyticsSort) : "total");
export type AnalyticsFilters = { q?: string; sort: AnalyticsSort; from?: string; to?: string; page?: number };

/** YYYY-MM-DD (an IST calendar day) to its start instant plus `addDays`; null for anything that is not a real date. */
const istDayStart = (v: string | undefined, addDays = 0) => {
  if (!v || !/^\d{4}-\d{2}-\d{2}$/.test(v)) return null;
  const d = new Date(`${v}T00:00:00+05:30`);
  return Number.isNaN(d.getTime()) ? null : new Date(d.getTime() + addDays * 86_400_000);
};
export const validDay = (v: string | undefined) => (istDayStart(v) ? (v as string) : "");

/**
 * Analytics page: every approved photographer with impressions (listing cards seen + profile views), calls and WhatsApp
 * messages inside the chosen IST date range (both ends inclusive, empty = open). Totals cover all matches, not one page.
 */
export const getAnalytics = (f: AnalyticsFilters) =>
  asAdmin(async (tx) => {
    const from = istDayStart(f.from)?.toISOString();
    const to = istDayStart(f.to, 1)?.toISOString();
    const range = (col: AnyPgColumn) => sql`${from ? sql`and ${col} >= ${from}::timestamptz` : sql``} ${to ? sql`and ${col} < ${to}::timestamptz` : sql``}`;
    const impressions = (kind: "listing" | "profile") =>
      sql<number>`(select count(*)::int from ${photographerImpressions} where ${photographerImpressions.photographerId} = "photographers"."id" and ${photographerImpressions.kind} = ${kind} ${range(photographerImpressions.createdAt)})`;
    const leads = (channel: "call" | "whatsapp") =>
      sql<number>`(select count(*)::int from ${contactLeads} where ${contactLeads.photographerId} = "photographers"."id" and ${contactLeads.channel} = ${channel} ${range(contactLeads.createdAt)})`;
    const base = tx.select({
      id: photographers.id, name: photographers.businessName, category: effectiveCategory.as("category"),
      listing: impressions("listing").as("listing"), profile: impressions("profile").as("profile"),
      calls: leads("call").as("calls"), messages: leads("whatsapp").as("messages"),
    }).from(photographers)
      .where(and(eq(photographers.status, "approved"), f.q?.trim() ? ilike(photographers.businessName, contains(f.q)) : undefined))
      .as("sq");
    const imp = sql<number>`${base.listing} + ${base.profile}`;
    const order = {
      total: [desc(sql`${imp} + ${base.calls} + ${base.messages}`)], impressions: [desc(imp)],
      calls: [desc(base.calls)], messages: [desc(base.messages)], name: [],
    }[f.sort];
    const [found, [totals]] = await Promise.all([
      tx.select().from(base).orderBy(...order, asc(base.name), asc(base.id)).limit(win(f.page ?? 1).limit).offset(win(f.page ?? 1).offset),
      tx.select({
        listing: sql<number>`coalesce(sum(${base.listing}), 0)::int`, profile: sql<number>`coalesce(sum(${base.profile}), 0)::int`,
        calls: sql<number>`coalesce(sum(${base.calls}), 0)::int`, messages: sql<number>`coalesce(sum(${base.messages}), 0)::int`,
        photographers: count(),
      }).from(base),
    ]);
    return { ...paged(found), totals };
  });
