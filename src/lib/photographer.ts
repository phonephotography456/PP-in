import "server-only";
import { cookies } from "next/headers";
import { and, asc, count, eq, inArray, ne, sql } from "drizzle-orm";
import {
  areas, cities, packageImages, packages, photographerCategoryLimits, photographerPhones, photographers, photographerServices,
  portfolioImages, portfolioSegments, services, smartphoneBrands, smartphoneModels, states,
} from "@/db/schema";
import { withUser } from "@/db/with-user";
import { getUser, requireRole, roleOf } from "@/lib/auth";
import { isUuid } from "@/lib/admin-data";
import { ensurePhotographerProfile } from "@/lib/photographer-profile";
import { effectiveCategory } from "@/lib/category";

export const LEVELS = packages.level.enumValues;
export type Level = (typeof LEVELS)[number];
/** One banner image per package (older packages may still hold up to 5). */
export const MAX_PACKAGE_IMAGES = 1;
export const MIN_PACKAGE_IMAGES = 1;
export const MAX_PORTFOLIO_IMAGES = 50;
/** Smartphone models a photographer can list (checked in syncModels; the pickers stop at this many). */
export const MAX_SMARTPHONES = 2;
/** Input names of a service portfolio's video links: at most 3 (also enforced by a DB check). */
export const PORTFOLIO_VIDEO_FIELDS = ["video1", "video2", "video3"] as const;

/**
 * Verified photographer identity or redirect. Every panel page and server action starts here;
 * the returned user id comes from supabase.auth.getUser(), never from client input.
 */
export const requirePhotographer = (strict = false) => requireRole("photographer", "/photographer/login", strict);

/**
 * "Add photographer" (admin): the admin sets a new photographer up through the same setup steps. While the admin is in
 * those steps this cookie holds that photographer's id, and asPhotographer / the image upload act on it. It only counts
 * for a verified admin (anyone else's cookie is ignored), and an admin can edit every photographer anyway.
 */
export const ACTING_COOKIE = "pp_add_photographer";
export const ACTING_COOKIE_OPTIONS = { httpOnly: true, sameSite: "lax", secure: process.env.NODE_ENV === "production", path: "/", maxAge: 60 * 60 * 8 } as const;

/** The verified admin and the photographer they are setting up, or null for everyone else. */
export async function actingTarget() {
  const id = (await cookies()).get(ACTING_COOKIE)?.value;
  if (!isUuid(id)) return null;
  const admin = await getUser();
  return admin && roleOf(admin) === "admin" ? { admin, id } : null;
}

/**
 * The acting target only while an admin is still setting up a new photographer (setup not finished). The same cookie
 * also marks "Edit as admin" on an existing photographer; that must not take over the Add photographer page.
 */
export async function actingSetupTarget() {
  const acting = await actingTarget();
  if (!acting) return null;
  const [p] = await withUser(acting.admin.id, (tx) =>
    tx.select({ done: photographers.onboardingCompleted }).from(photographers).where(eq(photographers.id, acting.id)).limit(1));
  return p && !p.done ? acting : null;
}

/** Where the setup steps live: the admin's page while an admin sets a photographer up, else the photographer's own. */
export const setupPath = async () => ((await actingTarget()) ? "/admin/photographers/add" : "/photographer/setup");

export type PanelTx = Parameters<Parameters<typeof withUser>[1]>[0];

/** Transaction as the photographer's own JWT: Postgres RLS + guard triggers apply on top of app checks. */
export async function asPhotographer<T>(fn: (tx: PanelTx, me: { id: string; userId: string; status: (typeof photographers.status.enumValues)[number] }) => Promise<T>, strict = false) {
  const acting = await actingTarget();
  if (acting) {
    // RLS runs as the admin (is_admin()); the photographer is the one named in the cookie.
    const out = await withUser(acting.admin.id, async (tx) => {
      const [me] = await tx.select({ id: photographers.id, userId: photographers.userId, status: photographers.status }).from(photographers).where(eq(photographers.id, acting.id)).limit(1);
      return me ? fn(tx, me) : null;
    });
    if (out === null) throw new Error("Photographer profile unavailable");
    return out;
  }
  const user = await requirePhotographer(strict);
  const run = () =>
    withUser(user.id, async (tx) => {
      const [me] = await tx
        .select({ id: photographers.id, userId: photographers.userId, status: photographers.status })
        .from(photographers)
        .where(eq(photographers.userId, user.id))
        .limit(1);
      return me ? fn(tx, me) : null;
    });
  let out = await run();
  if (out === null) {
    await ensurePhotographerProfile(user); // verified photographer without a profile row yet
    out = await run();
  }
  if (out === null) throw new Error("Photographer profile unavailable");
  return out;
}

/** Fields counted toward profile completion; shared by dashboard and the profile save. */
export function completion(p: {
  profilePhotoUrl: string | null; bannerUrl: string | null; about: string | null; phone: string | null;
  whatsapp: string | null; stateId: string | null; cityId: string | null; otherCity?: string | null;
}, counts: { models: number; services: number; packages: number }) {
  const items: [string, boolean, string][] = [
    ["Add contact phone and WhatsApp", !!(p.phone && p.whatsapp), "/photographer/profile"],
    ["Choose your state and city", !!(p.stateId && (p.cityId || p.otherCity)), "/photographer/profile"],
    ["Write your about text", !!p.about?.trim(), "/photographer/profile"],
    ["Select the smartphones you use", counts.models > 0, "/photographer/profile"],
    ["Add a profile photo", !!p.profilePhotoUrl, "/photographer/profile"],
    ["Add a banner image", !!p.bannerUrl, "/photographer/profile"],
    ["Add a service", counts.services > 0, "/photographer/services"],
    ["Create a package", counts.packages > 0, "/photographer/services"],
  ];
  const done = items.filter((i) => i[1]).length;
  return { items, percent: Math.round((done / items.length) * 100), core: items.slice(0, 4).every((i) => i[1]) };
}

export const getDashboardData = () =>
  asPhotographer(async (tx, me) => {
    // Counts and the few profile columns the page shows: no row lists, no long text (about is cut to 1 character,
    // enough to tell whether it is filled in).
    const [[p], [svc], [ph], pk, [img]] = await Promise.all([
      tx.select({
        businessName: photographers.businessName, slug: photographers.slug, status: photographers.status,
        profilePhotoUrl: photographers.profilePhotoUrl, bannerUrl: photographers.bannerUrl,
        about: sql<string | null>`left(btrim(${photographers.about}), 1)`,
        phone: photographers.phone, whatsapp: photographers.whatsapp, stateId: photographers.stateId, cityId: photographers.cityId, otherCity: photographers.otherCity,
      }).from(photographers).where(eq(photographers.id, me.id)),
      tx.select({ n: count() }).from(photographerServices).where(eq(photographerServices.photographerId, me.id)),
      tx.select({ n: count() }).from(photographerPhones).where(eq(photographerPhones.photographerId, me.id)),
      tx.select({ status: packages.status, n: count() }).from(packages).where(eq(packages.photographerId, me.id)).groupBy(packages.status),
      tx
        .select({ total: count(), pending: sql<number>`count(*) filter (where ${portfolioImages.status} = 'pending_review')::int` })
        .from(portfolioImages)
        .innerJoin(portfolioSegments, eq(portfolioSegments.id, portfolioImages.segmentId))
        .where(eq(portfolioSegments.photographerId, me.id)),
    ]);
    const counts = { models: ph.n, services: svc.n, packages: pk.reduce((a, r) => a + r.n, 0) };
    return {
      p, counts, completion: completion(p, counts),
      byStatus: (s: string) => pk.find((k) => k.status === s)?.n ?? 0,
      portfolio: { total: img.total, pending: img.pending },
    };
  });

/** `only` skips the lookup lists a page does not show (the setup steps use few of them); default loads everything. */
export const getProfileData = (only: { locations?: boolean; models?: boolean } = { locations: true, models: true }) =>
  asPhotographer(async (tx, me) => {
    const [[p], stateRows, cityRows, models, mine] = await Promise.all([
      tx.select().from(photographers).where(eq(photographers.id, me.id)),
      only.locations ? tx.select({ id: states.id, name: states.name, active: states.isActive }).from(states).orderBy(asc(states.sortOrder), asc(states.name)) : [],
      only.locations ? tx.select({ id: cities.id, stateId: cities.stateId, name: cities.name, active: cities.isActive }).from(cities).orderBy(asc(cities.sortOrder), asc(cities.name)) : [],
      only.models ? tx
        .select({ id: smartphoneModels.id, name: smartphoneModels.name, status: smartphoneModels.status, brandId: smartphoneBrands.id, brand: smartphoneBrands.name, brandStatus: smartphoneBrands.status })
        .from(smartphoneModels)
        .innerJoin(smartphoneBrands, eq(smartphoneBrands.id, smartphoneModels.brandId))
        .orderBy(asc(smartphoneBrands.sortOrder), asc(smartphoneBrands.name), asc(smartphoneModels.sortOrder), asc(smartphoneModels.name)) : [],
      tx.select({ modelId: photographerPhones.modelId }).from(photographerPhones).where(eq(photographerPhones.photographerId, me.id)), // always: decides which setup step is open
    ]);
    const [area] = p?.areaId ? await tx.select({ name: areas.name }).from(areas).where(eq(areas.id, p.areaId)) : [];
    return { p, areaName: area?.name ?? null, states: stateRows, cities: cityRows, models, selected: new Set(mine.map((m) => m.modelId)) };
  });

export const getServicesData = () =>
  asPhotographer(async (tx, me) => {
    const [mine, active, pk, imgs, filled, [tier]] = await Promise.all([
      tx
        .select({ id: services.id, name: services.name, slug: services.slug, status: services.status, travelStay: services.travelStayEnabled, location: services.locationEnabled, makeup: services.makeupEnabled, costume: services.costumeEnabled })
        .from(photographerServices)
        .innerJoin(services, eq(services.id, photographerServices.serviceId))
        .where(eq(photographerServices.photographerId, me.id))
        .orderBy(asc(services.sortOrder), asc(services.name)),
      tx.select({ id: services.id, name: services.name }).from(services).where(eq(services.status, "active")).orderBy(asc(services.sortOrder), asc(services.name)),
      tx.select().from(packages).where(eq(packages.photographerId, me.id)),
      // Images of this photographer's packages, joined on the owner, so they load alongside the packages, not after them.
      tx.select({ img: packageImages }).from(packageImages).innerJoin(packages, eq(packages.id, packageImages.packageId))
        .where(eq(packages.photographerId, me.id)).orderBy(asc(packageImages.sortOrder)).then((r) => r.map((x) => x.img)),
      // Service slugs whose portfolio already has a video or an active photo ("Edit portfolio" instead of "Add portfolio").
      tx.select({ slug: portfolioSegments.slug }).from(portfolioSegments)
        .where(and(eq(portfolioSegments.photographerId, me.id), sql`(cardinality(${portfolioSegments.videoUrls}) > 0 or exists (
          select 1 from ${portfolioImages} where ${portfolioImages.segmentId} = ${portfolioSegments.id} and ${portfolioImages.status} <> 'inactive'))`)),
      // Category and its service limit (0050): only the oldest <limit> services show on the website.
      tx.select({ category: effectiveCategory, maxServices: photographerCategoryLimits.maxServices }).from(photographers)
        .innerJoin(photographerCategoryLimits, sql`${photographerCategoryLimits.category} = ${effectiveCategory}`)
        .where(eq(photographers.id, me.id)),
    ]);
    const have = new Set(mine.map((s) => s.id));
    return {
      me,
      tier: tier ?? null,
      mine,
      portfolioFilled: filled.map((f) => f.slug),
      addable: active.filter((s) => !have.has(s.id)),
      packages: pk.map((k) => ({ ...k, images: imgs.filter((i) => i.packageId === k.id) })),
    };
  });

/**
 * One portfolio per service that has at least one package (not deactivated), in service order. A portfolio is the
 * segment whose slug equals the service slug. `used` counts every active image, as the upload limit does.
 */
export const getPortfolioData = () =>
  asPhotographer(async (tx, me) => {
    const [offered, segs] = await Promise.all([
      tx.selectDistinct({ name: services.name, slug: services.slug, sortOrder: services.sortOrder }).from(packages)
        .innerJoin(services, eq(services.id, packages.serviceId))
        .where(and(eq(packages.photographerId, me.id), ne(packages.status, "inactive")))
        .orderBy(asc(services.sortOrder), asc(services.name)),
      tx.select().from(portfolioSegments).where(eq(portfolioSegments.photographerId, me.id)),
    ]);
    const imgs = segs.length
      ? await tx.select().from(portfolioImages).where(inArray(portfolioImages.segmentId, segs.map((s) => s.id))).orderBy(asc(portfolioImages.sortOrder), asc(portfolioImages.createdAt))
      : [];
    const portfolios = offered.flatMap((svc) => {
      const seg = segs.find((s) => s.slug === svc.slug);
      return seg ? [{ id: seg.id, slug: svc.slug, service: svc.name, videoUrls: seg.videoUrls, images: imgs.filter((i) => i.segmentId === seg.id) }] : [];
    });
    return { portfolios, used: imgs.filter((i) => i.status !== "inactive").length };
  });

export type PanelReview = {
  id: string; service_name: string; package_level: Level | null; rating: number; title: string | null; review_text: string | null;
  reviewer_name: string | null; submitted_at: string; reply_text: string | null; replied_at: string | null;
};
export const REVIEWS_PAGE_SIZE = 20;
/** Live reviews of the photographer's own profile, one page. A SQL function (0058): photographers have no SELECT policy on reviews. */
export const getReviewsData = (page = 1) =>
  asPhotographer(async (tx) => {
    const rows = Array.from(await tx.execute<PanelReview>(sql`select * from public.my_photographer_reviews_page(${REVIEWS_PAGE_SIZE + 1}, ${(page - 1) * REVIEWS_PAGE_SIZE})`));
    return { rows: rows.slice(0, REVIEWS_PAGE_SIZE), hasNext: rows.length > REVIEWS_PAGE_SIZE };
  });

/**
 * Where a photographer belongs: "deactivated" (account switched off: only the contact page is open), "setup" while a new
 * photographer still has to finish the 5-step setup (/photographer/setup), else "ok". One query, no profile lookup first.
 */
export const panelGate = async (): Promise<"ok" | "setup" | "deactivated"> => {
  const user = await requirePhotographer();
  return withUser(user.id, async (tx) => {
    const [row] = await tx.select({ done: photographers.onboardingCompleted, status: photographers.status }).from(photographers).where(eq(photographers.userId, user.id));
    if (row?.status === "inactive") return "deactivated";
    return row && !row.done ? "setup" : "ok";
  });
};
