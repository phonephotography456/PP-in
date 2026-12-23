"use server";

import { revalidatePath } from "next/cache";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { and, asc, count, eq, inArray, ne, sql } from "drizzle-orm";
import {
  areas, blogPosts, cities, homepageBanners, landingPages, homepageFeaturedItems, homepageSections, packages, photographerPhones, photographers,
  photographerServices, portfolioImages, portfolioSegments, serviceReviews, contactMessages, services, siteSettings, smartphoneBrands, teamMembers, smartphoneModels, states, photographerCategoryLimits, rankingRules, sponsoredPlacements,
} from "@/db/schema";
import { approvePhotographer, asAdmin, dbMessage, requireAdmin, slugify } from "@/lib/admin";
import { searchPhotographers } from "@/lib/admin-data";
import { IMAGE_STATUSES, PACKAGE_STATUSES, PHOTOGRAPHER_STATUSES, isUuid, oneOf } from "@/lib/admin-data";
import { MIN_PRICE, readDeliverables, CATEGORIES, CATEGORY_LABEL, youtubeId, youtubeWatchUrl } from "@/lib/format";
import { isHomeSectionKey } from "@/lib/home-sections";
import { purgeAdminUrls, purgeUrls } from "@/lib/r2";
import { RESERVED_SLUGS } from "@/lib/resolve";
import { docImages, docIsEmpty, sanitizeDoc, type RichNode } from "@/lib/rich-text";
import { createClient } from "@/lib/supabase/server";
import { SOCIAL_MAX } from "@/lib/footer";
import { Invalidation } from "@/lib/cache-tags";
import { flush, footprintOf } from "@/lib/invalidate";
import { CONTENT_KEY, EDITABLE_PAGES, FAQ_A_MAX, FAQ_KEY, FAQ_MAX, FAQ_Q_MAX, PAGE_KEY, hasContent, parseEdits, type PageFaq } from "@/lib/page-seo";
import { findListing } from "@/lib/resolve";
import { checkArea } from "@/lib/areas";
import { ACTING_COOKIE, ACTING_COOKIE_OPTIONS } from "@/lib/photographer";
import { OTHER_CITY, email, passwordOk, phone10, str } from "@/lib/validate";

export type Result = { ok?: string; error?: string } | null;
type Tx = Parameters<Parameters<typeof asAdmin>[0]>[0];

class Rejected extends Error {}
function reject(msg: string): never {
  throw new Rejected(msg);
}

/**
 * Every action: verify admin first, run, map errors to a message, refresh admin + public pages. `inv` collects what the
 * write changed on the public site; it is applied only after the transaction committed (a failed write invalidates
 * nothing). An action that records nothing flushes every public page (safe default).
 */
async function run(work: (tx: Tx, inv: Invalidation) => Promise<string>): Promise<Result> {
  const inv = new Invalidation();
  try {
    const ok = await asAdmin((tx) => work(tx, inv), true);
    revalidatePath("/admin", "layout");
    await flush(inv, "action");
    return { ok };
  } catch (e) {
    if (e instanceof Rejected) return { error: e.message };
    // redirect() from requireRole must propagate
    if ((e as { digest?: string }).digest?.startsWith("NEXT_REDIRECT")) throw e;
    return { error: dbMessage(e) };
  }
}

/** run(), then delete the admin uploads the action left unused: only after the DB change committed. */
async function runAndPurge(work: (tx: Tx, stale: string[], inv: Invalidation) => Promise<string>): Promise<Result> {
  const stale: string[] = [];
  const res = await run((tx, inv) => work(tx, stale, inv));
  if (res?.ok && stale.length) await purgeAdminUrls(stale);
  return res;
}

/** Of the given image URLs, those no banner, state/city logo or page banner, service banner, featured item, CMS page or site setting uses any more (checked after the write). */
async function unused(tx: Tx, urls: (string | null | undefined)[]) {
  const list = [...new Set(urls.filter((x): x is string => !!x))];
  if (!list.length) return [];
  // One statement for all URLs, not one per image of the page being changed.
  const rows = await tx.execute<{ url: string }>(sql`select u.url from unnest(array[${sql.join(list.map((u) => sql`${u}::text`), sql`, `)}]) as u(url) where not (
      exists (select 1 from ${homepageBanners} where ${homepageBanners.imageUrl} = u.url)
      or exists (select 1 from ${states} where ${states.imageUrl} = u.url or ${states.bannerImageUrl} = u.url)
      or exists (select 1 from ${cities} where ${cities.imageUrl} = u.url or ${cities.bannerImageUrl} = u.url)
      or exists (select 1 from ${services} where ${services.bannerImageUrl} = u.url)
      or exists (select 1 from ${teamMembers} where ${teamMembers.imageUrl} = u.url)
      or exists (select 1 from ${homepageFeaturedItems} where ${homepageFeaturedItems.imageUrl} = u.url)
      or exists (select 1 from ${siteSettings} where position(u.url in ${siteSettings.value}) > 0)
      or exists (select 1 from ${blogPosts} where ${blogPosts.featuredImageUrl} = u.url or position(u.url in ${blogPosts.content}::text) > 0)
      or exists (select 1 from ${landingPages} where ${landingPages.bannerImageUrl} = u.url or position(u.url in ${landingPages.content}::text) > 0))`);
  return Array.from(rows, (r) => r.url);
}

const id = (fd: FormData) => (isUuid(fd.get("id")) ? (fd.get("id") as string) : reject("Invalid record."));
const uuidField = (fd: FormData, k: string) => (isUuid(fd.get(k)) ? (fd.get(k) as string) : reject("Invalid selection."));
const sortOrder = (fd: FormData) => {
  const n = Math.trunc(Number(fd.get("sortOrder") ?? 0));
  return Number.isFinite(n) ? Math.min(Math.max(n, 0), 9999) : 0;
};
const name = (fd: FormData, max: number) => str(fd.get("name"), max) || reject("Name is required.");
/** http(s) only; blocks javascript:/data: URLs. */
const httpUrl = (v: FormDataEntryValue | null, required = false) => {
  const s = str(v, 2000);
  if (!s) return required ? reject("Upload an image first.") : null;
  try {
    const u = new URL(s);
    return u.protocol === "https:" || u.protocol === "http:" ? s : reject("URL must start with http:// or https://");
  } catch {
    return reject("Enter a valid URL.");
  }
};
/** Site-relative path or http(s) URL. */
const linkUrl = (v: FormDataEntryValue | null) => {
  const s = str(v, 2000);
  if (!s) return null;
  return s.startsWith("/") && !s.startsWith("//") ? s : httpUrl(s);
};
const must = (rows: unknown[]) => (rows.length ? undefined : reject("Record not found."));

/** Photographer footprint of a package, portfolio segment / image or review: which pages show it. */
const ownerFootprint = {
  package: async (tx: Tx, pid: string) => { const [r] = await tx.select({ o: packages.photographerId }).from(packages).where(eq(packages.id, pid)); return r ? footprintOf(tx, { id: r.o }) : null; },
  segment: async (tx: Tx, sid: string) => { const [r] = await tx.select({ o: portfolioSegments.photographerId }).from(portfolioSegments).where(eq(portfolioSegments.id, sid)); return r ? footprintOf(tx, { id: r.o }) : null; },
  image: async (tx: Tx, iid: string) => {
    const [r] = await tx.select({ o: portfolioSegments.photographerId }).from(portfolioImages).innerJoin(portfolioSegments, eq(portfolioSegments.id, portfolioImages.segmentId)).where(eq(portfolioImages.id, iid));
    return r ? footprintOf(tx, { id: r.o }) : null;
  },
  review: async (tx: Tx, rid: string) => { const [r] = await tx.select({ o: serviceReviews.photographerId }).from(serviceReviews).where(eq(serviceReviews.id, rid)); return r ? footprintOf(tx, { id: r.o }) : null; },
};

// ---------- Photographers ----------
export async function setPhotographerStatus(_: Result, fd: FormData) {
  return run(async (tx, inv) => {
    const status = oneOf(PHOTOGRAPHER_STATUSES, fd.get("status")) ?? reject("Invalid status.");
    const photographerId = id(fd);
    inv.photographer(await footprintOf(tx, { id: photographerId }));
    if (status === "approved") return (await approvePhotographer(tx, photographerId)) ?? reject("Record not found.");
    must(await tx.update(photographers).set({ status }).where(eq(photographers.id, photographerId)).returning({ id: photographers.id }));
    return `Photographer ${status}.`;
  });
}

/** What the admin must type to confirm a permanent account deletion (same word in components/DeleteAccount.tsx). */
const DELETE_ACCOUNT_WORD = "deleteuser";

/**
 * Permanently deletes a photographer account: profile, packages, portfolio, reviews, leads and the login (SQL function,
 * admin only), then the stored image files once the delete has committed.
 */
export async function deletePhotographerAccount(_: Result, fd: FormData) {
  if (fd.get("confirm") !== DELETE_ACCOUNT_WORD) return { error: `Type ${DELETE_ACCOUNT_WORD} to confirm.` };
  const photographerId = isUuid(fd.get("id")) ? (fd.get("id") as string) : null;
  if (!photographerId) return { error: "Invalid photographer." };
  let files: string[] = [];
  const res = await run(async (tx, inv) => {
    inv.photographer(await footprintOf(tx, { id: photographerId }));
    const rows = await tx.execute<{ url: string }>(sql`select u as url from public.admin_delete_photographer(${photographerId}) as u`);
    files = Array.from(rows, (r) => r.url);
    return "Photographer account deleted.";
  });
  if (!res?.ok) return res;
  await purgeUrls(files, photographerId);
  const jar = await cookies();
  if (jar.get(ACTING_COOKIE)?.value === photographerId) jar.delete(ACTING_COOKIE);
  redirect("/admin/photographers");
}

/** Admin adds a photographer: creates the confirmed login + pending profile (SQL function, admin only), then opens the setup steps for it. */
export async function createPhotographer(_: Result, fd: FormData) {
  const addr = email(fd.get("email"));
  const businessName = str(fd.get("name"), 150);
  const password = fd.get("password");
  if (!businessName) return { error: "Name is required." };
  if (!addr) return { error: "Enter a valid email address." };
  if (!passwordOk(password)) return { error: "Password must be 8-72 characters." };
  let created = "";
  const res = await run(async (tx) => {
    const [row] = await tx.execute<{ id: string }>(sql`select public.admin_create_photographer(${addr}, ${password}, ${businessName}) as id`);
    created = row.id;
    return "Photographer account created.";
  });
  if (!res?.ok) return res;
  (await cookies()).set(ACTING_COOKIE, created, ACTING_COOKIE_OPTIONS);
  redirect("/admin/photographers/add");
}

/** Leaves the setup steps without finishing. The photographer stays pending and can be edited from the photographer's page. */
export async function exitAddPhotographer(): Promise<Result> {
  await requireAdmin(true);
  (await cookies()).delete(ACTING_COOKIE);
  redirect("/admin/photographers");
}

const EDIT_TABS = ["packages", "portfolio"] as const;
const editTab = (fd: FormData) => EDIT_TABS.find((t) => t === fd.get("tab")) ?? "packages";

/**
 * "Edit as admin" on an existing photographer: the photographer's own Services & Packages and Portfolio editors then
 * work for that photographer under the admin's login (same acting cookie as Add photographer; see actingTarget).
 */
export async function startEditAsAdmin(_: Result, fd: FormData): Promise<Result> {
  await requireAdmin(true);
  const photographerId = fd.get("id");
  if (!isUuid(photographerId)) return { error: "Invalid photographer." };
  (await cookies()).set(ACTING_COOKIE, photographerId, ACTING_COOKIE_OPTIONS);
  redirect(`/admin/photographers?view=${photographerId}&dtab=${editTab(fd)}`);
}

export async function stopEditAsAdmin(_: Result, fd: FormData): Promise<Result> {
  await requireAdmin(true);
  (await cookies()).delete(ACTING_COOKIE);
  const photographerId = fd.get("id");
  redirect(isUuid(photographerId) ? `/admin/photographers?view=${photographerId}&dtab=${editTab(fd)}` : "/admin/photographers");
}

const optionalPhone = (v: FormDataEntryValue | null, label: string) =>
  str(v, 20) ? phone10(v) || reject(`${label} must be a 10-digit mobile number.`) : null;

export async function updatePhotographer(_: Result, fd: FormData) {
  return run(async (tx, inv) => {
    inv.photographer(await footprintOf(tx, { id: id(fd) })); // where the photographer shows now ...
    const rawEmail = str(fd.get("email"));
    const mail = rawEmail ? email(rawEmail) || reject("Enter a valid email.") : null;
    // State / city: only admins change them after setup. Both empty, or a city that belongs to the chosen state.
    const stateId = isUuid(fd.get("stateId")) ? (fd.get("stateId") as string) : null;
    // "Other" keeps the place the photographer typed; picking a real city clears it.
    const isOther = fd.get("cityId") === OTHER_CITY;
    const otherCity = isOther ? str(fd.get("otherCity"), 100) || reject("Enter the city or place.") : null;
    const cityId = isUuid(fd.get("cityId")) ? (fd.get("cityId") as string) : null;
    if ((cityId || isOther) && !stateId) reject("Choose a state first.");
    if (stateId && !cityId && !isOther) reject("Choose a city.");
    if (cityId) {
      const [c] = await tx.select({ stateId: cities.stateId }).from(cities).where(eq(cities.id, cityId));
      if (!c || c.stateId !== stateId) reject("That city is not in the chosen state.");
    }
    const photographerId = id(fd);
    const [curArea] = await tx.select({ areaId: photographers.areaId }).from(photographers).where(eq(photographers.id, photographerId));
    const areaId = await checkArea(tx, cityId, fd.get("areaId"), curArea?.areaId ?? null).catch((e: Error) => reject(e.message));
    const slug = slugify(str(fd.get("slug"), 150)) || reject("The public page URL cannot be empty.");
    must(await tx.update(photographers).set({
      businessName: name(fd, 150),
      slug,
      phone: optionalPhone(fd.get("phone"), "Phone"),
      whatsapp: optionalPhone(fd.get("whatsapp"), "WhatsApp"),
      email: mail,
      about: str(fd.get("about"), 5000) || null,
      instagramUrl: httpUrl(fd.get("instagramUrl")),
      youtubeUrl: httpUrl(fd.get("youtubeUrl")),
      websiteUrl: httpUrl(fd.get("websiteUrl")),
      logoUrl: httpUrl(fd.get("logoUrl")),
      profilePhotoUrl: httpUrl(fd.get("profilePhotoUrl")),
      bannerUrl: httpUrl(fd.get("bannerUrl")),
      stateId, cityId, areaId, otherCity,
    }).where(eq(photographers.id, photographerId)).returning({ id: photographers.id }));
    // Smartphones: the ticked set replaces the saved one (admins are not held to the photographer's limit of 2).
    const wanted = [...new Set(fd.getAll("modelId").filter(isUuid))] as string[];
    if (wanted.length) {
      const found = await tx.select({ id: smartphoneModels.id }).from(smartphoneModels).where(inArray(smartphoneModels.id, wanted));
      if (found.length !== wanted.length) reject("One of the selected smartphone models does not exist.");
    }
    const have = (await tx.select({ modelId: photographerPhones.modelId }).from(photographerPhones).where(eq(photographerPhones.photographerId, photographerId))).map((r) => r.modelId);
    const drop = have.filter((m) => !wanted.includes(m));
    if (drop.length) await tx.delete(photographerPhones).where(and(eq(photographerPhones.photographerId, photographerId), inArray(photographerPhones.modelId, drop)));
    const add = wanted.filter((m) => !have.includes(m));
    if (add.length) await tx.insert(photographerPhones).values(add.map((modelId) => ({ photographerId, modelId })));
    inv.photographer(await footprintOf(tx, { id: photographerId })); // ... and where after the edit (slug, city, smartphones may have changed)
    return "Photographer saved.";
  });
}

// ---------- Packages and portfolio videos (admin edits on the photographer's page; status is not changed) ----------
const triState = (v: FormDataEntryValue | null) => (v === "yes" ? true : v === "no" ? false : null);
const money = (fd: FormData, field: string, label: string) => {
  const n = Number(str(fd.get(field), 12).replace(/,/g, ""));
  return Number.isFinite(n) && n >= MIN_PRICE && n < 100_000_000 ? Math.round(n * 100) / 100 : reject(`Enter ${label} of at least ₹${MIN_PRICE}.`);
};
const watchUrl = (v: FormDataEntryValue | null) => {
  const raw = str(v, 300);
  if (!raw) return null;
  const vid = youtubeId(raw);
  return vid ? youtubeWatchUrl(vid) : reject("Enter a valid YouTube video link (for example https://www.youtube.com/watch?v=...).");
};

export async function updatePackage(_: Result, fd: FormData) {
  return run(async (tx, inv) => {
    inv.photographer(await ownerFootprint.package(tx, id(fd)));
    const basePrice = money(fd, "basePrice", "a base price");
    const offerPrice = money(fd, "offerPrice", "an offer price");
    if (offerPrice >= basePrice) reject("Offer price must be less than the base price.");
    must(await tx.update(packages).set({
      basePrice: basePrice.toFixed(2), offerPrice: offerPrice.toFixed(2), price: offerPrice.toFixed(2),
      inclusions: str(fd.get("inclusions"), 4000).split("\n").map((l) => l.trim()).filter(Boolean).join("\n") || reject("List what is included."),
      shortDescription: str(fd.get("shortDescription"), 300) || null,
      detailedDescription: str(fd.get("detailedDescription"), 8000) || null,
      youtubeUrl: watchUrl(fd.get("youtubeUrl")),
      ...readDeliverables((k) => str(fd.get(k), 6), reject),
      travelStayIncluded: triState(fd.get("travelStayIncluded")), locationIncluded: triState(fd.get("locationIncluded")),
      makeupIncluded: triState(fd.get("makeupIncluded")), costumeIncluded: triState(fd.get("costumeIncluded")),
    }).where(eq(packages.id, id(fd))).returning({ id: packages.id }));
    return "Package saved.";
  });
}

export async function updatePortfolioVideos(_: Result, fd: FormData) {
  return run(async (tx, inv) => {
    inv.photographer(await ownerFootprint.segment(tx, id(fd)));
    const videoUrls = [...new Set(["video1", "video2", "video3"].flatMap((k) => watchUrl(fd.get(k)) ?? []))];
    must(await tx.update(portfolioSegments).set({ videoUrls }).where(eq(portfolioSegments.id, id(fd))).returning({ id: portfolioSegments.id }));
    return "Videos saved.";
  });
}

// ---------- Reviews ----------
/** Reviews publish without moderation (0049); an admin can remove one afterwards. */
export async function deleteReview(_: Result, fd: FormData) {
  return run(async (tx, inv) => {
    inv.photographer(await ownerFootprint.review(tx, id(fd)));
    must(await tx.delete(serviceReviews).where(eq(serviceReviews.id, id(fd))).returning({ id: serviceReviews.id }));
    return "Review deleted.";
  });
}

// ---------- Categorisation ----------
/** Service limit per category; blank = no limit. Affects every photographer of that category, so every public page. */
export async function saveCategoryLimits(_: Result, fd: FormData) {
  return run(async (tx, inv) => {
    for (const category of CATEGORIES) {
      const raw = str(fd.get(category), 4);
      const max = raw === "" ? null : Number(raw);
      if (max !== null && (!Number.isInteger(max) || max < 1 || max > 100)) reject(`${CATEGORY_LABEL[category]}: enter a whole number from 1 to 100, or leave it blank for no limit.`);
      await tx.update(photographerCategoryLimits).set({ maxServices: max }).where(eq(photographerCategoryLimits.category, category));
    }
    inv.all();
    return "Limits saved.";
  });
}

/** Sets one photographer's category by hand. Setting New restarts its 30 days (DB trigger). */
export async function setPhotographerCategory(_: Result, fd: FormData) {
  return run(async (tx, inv) => {
    const category = oneOf(CATEGORIES, fd.get("category")) ?? reject("Invalid category.");
    inv.photographer(await footprintOf(tx, { id: id(fd) }));
    must(await tx.update(photographers).set({ category }).where(eq(photographers.id, id(fd))).returning({ id: photographers.id }));
    return `Category set to ${CATEGORY_LABEL[category]}.`;
  });
}

// ---------- Master data (services / brands / models) ----------
const ENTITIES = {
  service: { label: "Service", table: services },
  brand: { label: "Brand", table: smartphoneBrands },
  model: { label: "Model", table: smartphoneModels },
} as const;
type Entity = keyof typeof ENTITIES;
const entity = (fd: FormData): Entity => {
  const e = fd.get("entity");
  return e === "service" || e === "brand" || e === "model" ? e : reject("Invalid record type.");
};

export async function saveMaster(_: Result, fd: FormData) {
  return runAndPurge(async (tx, stale) => {
    const e = entity(fd);
    const n = name(fd, e === "brand" ? 50 : 100);
    const base = { name: n, sortOrder: sortOrder(fd) };
    const rowId = isUuid(fd.get("id")) ? (fd.get("id") as string) : null;
    // Slug is set on create only: it appears in public URLs and must stay stable on rename.
    const slug = slugify(n) || reject("Name must contain letters or numbers.");
    if (e === "service") {
      const description = str(fd.get("description"), 1000) || null;
      const extras = {
        travelStayEnabled: fd.get("travelStayEnabled") === "on", locationEnabled: fd.get("locationEnabled") === "on",
        makeupEnabled: fd.get("makeupEnabled") === "on", costumeEnabled: fd.get("costumeEnabled") === "on",
      };
      const showOnHome = fd.get("showOnHome") === "on";
      const v = { ...base, ...extras, showOnHome, description, ...heroFields(fd) };
      if (rowId) {
        const [old] = await tx.select({ url: services.bannerImageUrl }).from(services).where(eq(services.id, rowId));
        must(await tx.update(services).set(v).where(eq(services.id, rowId)).returning({ id: services.id }));
        stale.push(...(await unused(tx, [old?.url])));
      } else await tx.insert(services).values({ ...v, slug });
    } else if (e === "brand") {
      if (rowId) must(await tx.update(smartphoneBrands).set(base).where(eq(smartphoneBrands.id, rowId)).returning({ id: smartphoneBrands.id }));
      else await tx.insert(smartphoneBrands).values({ ...base, slug: slug.slice(0, 50) });
    } else {
      if (rowId) must(await tx.update(smartphoneModels).set(base).where(eq(smartphoneModels.id, rowId)).returning({ id: smartphoneModels.id }));
      else await tx.insert(smartphoneModels).values({ ...base, brandId: uuidField(fd, "brandId"), slug });
    }
    return `${ENTITIES[e].label} saved.`;
  });
}

/** Active/inactive toggle. Never deletes, so photographers' services/phones and package history stay intact. */
export async function setMasterStatus(_: Result, fd: FormData) {
  return run(async (tx) => {
    const e = entity(fd);
    const status = fd.get("status") === "active" ? "active" : "inactive";
    const t = ENTITIES[e].table;
    must(await tx.update(t).set({ status }).where(eq(t.id, id(fd))).returning({ id: t.id }));
    return `${ENTITIES[e].label} ${status === "active" ? "activated" : "deactivated"}.`;
  });
}

/** Delete is allowed only for unreferenced records: FKs cascade, so deleting a used one would erase history. */
export async function deleteMaster(_: Result, fd: FormData) {
  return run(async (tx) => {
    const e = entity(fd);
    const rowId = id(fd);
    const used =
      e === "service"
        ? (await tx.select({ n: count() }).from(packages).where(eq(packages.serviceId, rowId)))[0].n +
          (await tx.select({ n: count() }).from(photographerServices).where(eq(photographerServices.serviceId, rowId)))[0].n +
          (await tx.select({ n: count() }).from(serviceReviews).where(eq(serviceReviews.serviceId, rowId)))[0].n
        : e === "brand"
          ? (await tx.select({ n: count() }).from(smartphoneModels).where(eq(smartphoneModels.brandId, rowId)))[0].n
          : (await tx.select({ n: count() }).from(photographerPhones).where(eq(photographerPhones.modelId, rowId)))[0].n;
    if (used) reject("This record is in use. Deactivate it instead of deleting.");
    const t = ENTITIES[e].table;
    must(await tx.delete(t).where(eq(t.id, rowId)).returning({ id: t.id }));
    return `${ENTITIES[e].label} deleted.`;
  });
}

// ---------- Locations ----------
/** Page fields (state/city/service): banner image, custom H1. Empty = automatic text, no banner. */
const heroFields = (fd: FormData) => ({
  bannerImageUrl: httpUrl(fd.get("bannerImageUrl")),
  heading: str(fd.get("heading"), 200) || null,
});

export async function saveState(_: Result, fd: FormData) {
  return runAndPurge(async (tx, stale) => {
    const n = name(fd, 100);
    const base = { name: n, sortOrder: sortOrder(fd), ...heroFields(fd), description: str(fd.get("description"), 1000) || null };
    if (isUuid(fd.get("id"))) {
      const [old] = await tx.select({ url: states.bannerImageUrl }).from(states).where(eq(states.id, id(fd)));
      must(await tx.update(states).set(base).where(eq(states.id, id(fd))).returning({ id: states.id }));
      stale.push(...(await unused(tx, [old?.url])));
    } else await tx.insert(states).values({ ...base, slug: slugify(n) || reject("Name must contain letters or numbers.") });
    return "State saved.";
  });
}

/**
 * Edits a city (cities come from the seeded list, none are added by hand). A new name gives the city a new URL slug; a
 * database trigger (0072) records the old slug, so the old URL redirects, and moves the city page's Page Details text.
 */
export async function saveCity(_: Result, fd: FormData) {
  return runAndPurge(async (tx, stale) => {
    const n = name(fd, 100);
    const base = { name: n, sortOrder: sortOrder(fd), ...heroFields(fd), description: str(fd.get("description"), 1000) || null };
    const [old] = await tx.select({ url: cities.bannerImageUrl, slug: cities.slug, stateId: cities.stateId, name: cities.name }).from(cities).where(eq(cities.id, id(fd)));
    if (!old) reject("City not found.");
    let slug = old.slug;
    if (n !== old.name) {
      slug = slugify(n) || reject("Name must contain letters or numbers.");
      const [taken] = await tx.select({ id: cities.id }).from(cities).where(and(eq(cities.stateId, old.stateId), eq(cities.slug, slug), ne(cities.id, id(fd))));
      if (taken) reject(`Another city in this state already uses the URL "${slug}". Rename or merge it first.`);
    }
    must(await tx.update(cities).set({ ...base, slug }).where(eq(cities.id, id(fd))).returning({ id: cities.id }));
    stale.push(...(await unused(tx, [old.url])));
    return slug === old.slug ? "City saved." : `City saved. Its URL is now /${slug}; the old URL redirects.`;
  });
}

export async function setLocationActive(_: Result, fd: FormData) {
  return run(async (tx) => {
    const isActive = fd.get("active") === "1";
    const kind = fd.get("kind") === "state" ? states : cities;
    must(await tx.update(kind).set({ isActive }).where(eq(kind.id, id(fd))).returning({ id: kind.id }));
    return isActive ? "Activated." : "Deactivated.";
  });
}

/**
 * Admin > Locations tick list of one state: the ticked cities become enabled (with all their areas), the others disabled.
 * A city that photographers use stays enabled here: deactivate it with its own button, which is a deliberate step.
 * Enabling any city enables its state.
 */
export async function setStateCities(_: Result, fd: FormData) {
  return run(async (tx) => {
    const stateId = isUuid(fd.get("stateId")) ? (fd.get("stateId") as string) : reject("Invalid state.");
    const ticked = new Set(fd.getAll("cityId").filter(isUuid) as string[]);
    const rows = await tx.select({ id: cities.id, isActive: cities.isActive, uses: sql<number>`(select count(*) from ${photographers} p where p.city_id = ${cities.id})::int` }).from(cities).where(eq(cities.stateId, stateId));
    const want = (c: (typeof rows)[number]) => ticked.has(c.id) || (c.isActive && c.uses > 0);
    const on = rows.filter((c) => want(c) && !c.isActive).map((c) => c.id);
    const off = rows.filter((c) => !want(c) && c.isActive).map((c) => c.id);
    if (on.length) await tx.update(cities).set({ isActive: true }).where(inArray(cities.id, on));
    if (off.length) await tx.update(cities).set({ isActive: false }).where(inArray(cities.id, off));
    if (rows.some(want)) await tx.update(states).set({ isActive: true }).where(eq(states.id, stateId));
    return `Saved: ${on.length} enabled, ${off.length} disabled.`;
  });
}

// ---------- Areas (localities of a city) ----------
// No page of their own, so a rename or a delete needs no redirect: cards and profiles read the current name.
const areaFields = (fd: FormData) => {
  const n = name(fd, 120);
  const pin = str(fd.get("pincode"), 6);
  if (pin && !/^\d{6}$/.test(pin)) reject("Pincode must be 6 digits.");
  return { name: n, slug: (slugify(n) || reject("Name must contain letters or numbers.")).slice(0, 120), pincode: pin || null };
};

export async function saveArea(_: Result, fd: FormData) {
  return run(async (tx, inv) => {
    const f = areaFields(fd);
    const [cur] = await tx.select({ cityId: areas.cityId }).from(areas).where(eq(areas.id, id(fd)));
    if (!cur) reject("Area not found.");
    const [taken] = await tx.select({ id: areas.id }).from(areas).where(and(eq(areas.cityId, cur.cityId), eq(areas.slug, f.slug), ne(areas.id, id(fd))));
    if (taken) reject("This city already has an area with that name.");
    must(await tx.update(areas).set(f).where(eq(areas.id, id(fd))).returning({ id: areas.id }));
    inv.all(); // cards and profiles show the area name
    return "Area saved.";
  });
}

export async function addArea(_: Result, fd: FormData) {
  return run(async (tx, inv) => {
    const f = areaFields(fd);
    const cityId = uuidField(fd, "cityId");
    const [taken] = await tx.select({ id: areas.id }).from(areas).where(and(eq(areas.cityId, cityId), eq(areas.slug, f.slug)));
    if (taken) reject("This city already has an area with that name.");
    await tx.insert(areas).values({ ...f, cityId });
    inv.none();
    return "Area added.";
  });
}

/** Photographers who chose the area keep their city; their area is cleared (FK set null). */
export async function deleteArea(_: Result, fd: FormData) {
  return run(async (tx, inv) => {
    must(await tx.delete(areas).where(eq(areas.id, id(fd))).returning({ id: areas.id }));
    inv.all();
    return "Area deleted.";
  });
}

/** FKs null out photographer location on delete, so only unreferenced locations may be deleted. */
export async function deleteLocation(_: Result, fd: FormData) {
  return run(async (tx) => {
    const rowId = id(fd);
    if (fd.get("kind") === "state") {
      const [c] = await tx.select({ n: count() }).from(cities).where(eq(cities.stateId, rowId));
      const [p] = await tx.select({ n: count() }).from(photographers).where(eq(photographers.stateId, rowId));
      if (c.n || p.n) reject("This state has cities or photographers. Deactivate it instead.");
      must(await tx.delete(states).where(eq(states.id, rowId)).returning({ id: states.id }));
    } else {
      const [p] = await tx.select({ n: count() }).from(photographers).where(eq(photographers.cityId, rowId));
      if (p.n) reject("Photographers use this city. Deactivate it instead.");
      must(await tx.delete(cities).where(eq(cities.id, rowId)).returning({ id: cities.id }));
    }
    return "Deleted.";
  });
}

// ---------- Packages & portfolio ----------
// Moderation transitions. An admin can publish a photographer's draft (it needs a banner image, enforced by the DB);
// only the photographer edits, submits or withdraws it.
const PACKAGE_MOVES: Record<string, string[]> = {
  draft: ["published"],
  pending_review: ["published", "rejected"],
  published: ["inactive"],
  rejected: ["published"],
  inactive: ["published"],
};

export async function setPackageStatus(_: Result, fd: FormData) {
  return run(async (tx, inv) => {
    inv.photographer(await ownerFootprint.package(tx, id(fd)));
    const status = oneOf(PACKAGE_STATUSES, fd.get("status")) ?? reject("Invalid status.");
    const [cur] = await tx.select({ status: packages.status }).from(packages).where(eq(packages.id, id(fd))).limit(1);
    if (!cur) reject("Package not found.");
    if (!PACKAGE_MOVES[cur.status]?.includes(status)) reject(`A ${cur.status.replace("_", " ")} package cannot move to ${status.replace("_", " ")}.`);
    // DB trigger rejects publish unless the package has a banner image; message is surfaced by run().
    await tx.update(packages).set({ status }).where(eq(packages.id, id(fd)));
    return `Package ${status}.`;
  });
}

export async function setImageStatus(_: Result, fd: FormData) {
  return run(async (tx, inv) => {
    inv.photographer(await ownerFootprint.image(tx, id(fd)));
    const status = oneOf(IMAGE_STATUSES, fd.get("status")) ?? reject("Invalid status.");
    must(await tx.update(portfolioImages).set({ status }).where(eq(portfolioImages.id, id(fd))).returning({ id: portfolioImages.id }));
    return `Image ${status.replace("_", " ")}.`;
  });
}

// ---------- Homepage ----------
export async function saveBanner(_: Result, fd: FormData) {
  return runAndPurge(async (tx, stale, inv) => {
    inv.home();
    const v = {
      imageUrl: httpUrl(fd.get("imageUrl"), true)!,
      heading: str(fd.get("heading"), 200) || null,
      description: str(fd.get("description"), 1000) || null,
      linkUrl: linkUrl(fd.get("linkUrl")),
      sortOrder: sortOrder(fd),
      isActive: fd.get("isActive") === "on",
    };
    if (isUuid(fd.get("id"))) {
      const [old] = await tx.select({ url: homepageBanners.imageUrl }).from(homepageBanners).where(eq(homepageBanners.id, id(fd)));
      must(await tx.update(homepageBanners).set(v).where(eq(homepageBanners.id, id(fd))).returning({ id: homepageBanners.id }));
      stale.push(...(await unused(tx, [old?.url])));
    } else await tx.insert(homepageBanners).values(v);
    return "Banner saved.";
  });
}

export async function deleteBanner(_: Result, fd: FormData) {
  return runAndPurge(async (tx, stale, inv) => {
    inv.home();
    const rows = await tx.delete(homepageBanners).where(eq(homepageBanners.id, id(fd))).returning({ url: homepageBanners.imageUrl });
    must(rows);
    stale.push(...(await unused(tx, [rows[0].url])));
    return "Banner deleted.";
  });
}

export async function setSectionActive(_: Result, fd: FormData) {
  return run(async (tx, inv) => {
    inv.home();
    const key = str(fd.get("key"), 40);
    if (!isHomeSectionKey(key)) reject("Unknown section.");
    const isActive = fd.get("active") === "1";
    await tx.insert(homepageSections).values({ key, isActive }).onConflictDoUpdate({ target: homepageSections.key, set: { isActive } });
    return isActive ? "Section shown." : "Section hidden.";
  });
}

export async function saveLocationLogo(_: Result, fd: FormData) {
  return runAndPurge(async (tx, stale) => {
    const imageUrl = httpUrl(fd.get("imageUrl"));
    const kind = fd.get("kind");
    const t = kind === "state" ? states : kind === "city" ? cities : reject("Choose a state or city.");
    const [old] = await tx.select({ url: t.imageUrl }).from(t).where(eq(t.id, id(fd)));
    must(await tx.update(t).set({ imageUrl }).where(eq(t.id, id(fd))).returning({ id: t.id }));
    stale.push(...(await unused(tx, [old?.url])));
    return imageUrl ? "Logo saved." : "Logo removed.";
  });
}

const BRANDING_KEYS = ["logo_url", "favicon_url"];
/** Site logo (header + footer) and favicon. An empty field restores the built-in default. */
export async function saveBranding(_: Result, fd: FormData) {
  return runAndPurge(async (tx, stale) => {
    const old = await tx.select().from(siteSettings).where(inArray(siteSettings.key, BRANDING_KEYS));
    for (const key of BRANDING_KEYS) {
      const value = httpUrl(fd.get(key));
      if (value) await tx.insert(siteSettings).values({ key, value }).onConflictDoUpdate({ target: siteSettings.key, set: { value } });
      else await tx.delete(siteSettings).where(eq(siteSettings.key, key));
    }
    stale.push(...(await unused(tx, old.map((r) => r.value))));
    return "Branding saved.";
  });
}

/** A list of social links sent as JSON (name + URL each), validated; at most SOCIAL_MAX. Shared by the footer and team forms. */
function socialFromForm(fd: FormData, key: string) {
  let raw: unknown;
  try { raw = JSON.parse(String(fd.get(key) ?? "[]")); } catch { reject("Social links could not be read."); }
  if (!Array.isArray(raw)) reject("Social links could not be read.");
  if (raw.length > SOCIAL_MAX) reject(`At most ${SOCIAL_MAX} social links.`);
  return raw.map((x: { label?: unknown; url?: unknown }, i: number) => {
    const label = str(x?.label, 40) || reject(`Link ${i + 1}: name is required.`);
    return { label, url: httpUrl(String(x?.url ?? "")) ?? reject(`Link ${i + 1}: enter a URL.`) };
  });
}

// ---------- Team (editors and moderators credited on blog posts) ----------
export async function saveTeamMember(_: Result, fd: FormData) {
  return runAndPurge(async (tx, stale) => {
    const role = fd.get("role");
    const v = {
      name: name(fd, 120),
      role: role === "moderator" ? ("moderator" as const) : role === "editor" ? ("editor" as const) : reject("Choose Editor or Moderator."),
      imageUrl: httpUrl(fd.get("imageUrl")),
      bio: str(fd.get("bio"), 600) || null,
      social: socialFromForm(fd, "social"),
      sortOrder: sortOrder(fd),
      isActive: fd.get("isActive") === "on",
    };
    if (isUuid(fd.get("id"))) {
      const [old] = await tx.select({ img: teamMembers.imageUrl }).from(teamMembers).where(eq(teamMembers.id, id(fd)));
      must(old ? [old] : []);
      await tx.update(teamMembers).set(v).where(eq(teamMembers.id, id(fd)));
      stale.push(...(await unused(tx, [old.img])));
      return "Team member saved.";
    }
    await tx.insert(teamMembers).values(v);
    return "Team member added.";
  });
}

// ---------- Contact messages ----------
export async function markContactRead(_: Result, fd: FormData) {
  return run(async (tx, inv) => {
    inv.none();
    must(await tx.update(contactMessages).set({ isRead: true }).where(eq(contactMessages.id, id(fd))).returning({ id: contactMessages.id }));
    return "Marked as read.";
  });
}

export async function deleteContactMessage(_: Result, fd: FormData) {
  return run(async (tx, inv) => {
    inv.none();
    must(await tx.delete(contactMessages).where(eq(contactMessages.id, id(fd))).returning({ id: contactMessages.id }));
    return "Message deleted.";
  });
}

export async function deleteTeamMember(_: Result, fd: FormData) {
  return runAndPurge(async (tx, stale) => {
    const rows = await tx.delete(teamMembers).where(eq(teamMembers.id, id(fd))).returning({ img: teamMembers.imageUrl });
    must(rows);
    stale.push(...(await unused(tx, [rows[0].img])));
    return "Team member deleted. Posts keep their text; the credit is removed.";
  });
}

/** Footer copyright line and social links (a list of label + URL). Empty copyright = default; an empty list hides the links. */
export async function saveFooter(_: Result, fd: FormData) {
  return run(async (tx) => {
    const copyright = str(fd.get("footer_copyright"), 200);
    const social = socialFromForm(fd, "footer_social");
    const save = (key: string, value: string) =>
      tx.insert(siteSettings).values({ key, value }).onConflictDoUpdate({ target: siteSettings.key, set: { value } });
    if (copyright) await save("footer_copyright", copyright);
    else await tx.delete(siteSettings).where(eq(siteSettings.key, "footer_copyright"));
    await save("footer_social", JSON.stringify(social));
    return "Footer saved.";
  });
}

/** Rejects a path that is not one of the public pages Page Details manages. */
async function knownPage(tx: Tx, path: string) {
  const [root, state, second, third, extra] = path.slice(1).split("/");
  if (root === "phone-photographers" && state) {
    if (extra !== undefined || !(await findListing(tx, state, second, third))) reject("Unknown page.");
  } else if (!EDITABLE_PAGES.some((p) => p.path === path)) {
    const slug = path.startsWith("/services/") ? path.slice("/services/".length) : "";
    if (!slug || !(await tx.select({ id: services.id }).from(services).where(eq(services.slug, slug))).length) reject("Unknown page.");
  }
}

/** Written content below the cards of a service, state or city page. Empty = nothing shown. */
export async function savePageContent(_: Result, fd: FormData) {
  return runAndPurge(async (tx, stale) => {
    const path = str(fd.get("path"), 200);
    if (!hasContent(path)) reject("Unknown page.");
    await knownPage(tx, path);
    const doc = contentDoc(fd);
    const key = CONTENT_KEY + path;
    const [old] = await tx.select({ value: siteSettings.value }).from(siteSettings).where(eq(siteSettings.key, key));
    if (docIsEmpty(doc)) await tx.delete(siteSettings).where(eq(siteSettings.key, key));
    else {
      const value = JSON.stringify(doc);
      await tx.insert(siteSettings).values({ key, value }).onConflictDoUpdate({ target: siteSettings.key, set: { value } });
    }
    if (old) stale.push(...(await unused(tx, docImages(sanitizeDoc(old.value)))));
    return "Content saved.";
  });
}

/** FAQs of a service, state or city page (shown with FAQPage markup). No pairs = nothing shown. */
export async function savePageFaqs(_: Result, fd: FormData) {
  return run(async (tx) => {
    const path = str(fd.get("path"), 200);
    if (!hasContent(path)) reject("Unknown page.");
    await knownPage(tx, path);
    const qs = fd.getAll("q"), as = fd.getAll("a");
    if (qs.length > FAQ_MAX || as.length !== qs.length) reject(`At most ${FAQ_MAX} FAQs.`);
    const faqs: PageFaq[] = [];
    qs.forEach((q, i) => {
      const pair = { q: str(q, FAQ_Q_MAX), a: str(as[i], FAQ_A_MAX) };
      if (!pair.q && !pair.a) return;
      if (!pair.q || !pair.a) reject(`FAQ ${i + 1}: add both the question and the answer.`);
      faqs.push(pair);
    });
    const key = FAQ_KEY + path;
    if (!faqs.length) await tx.delete(siteSettings).where(eq(siteSettings.key, key));
    else {
      const value = JSON.stringify(faqs);
      await tx.insert(siteSettings).values({ key, value }).onConflictDoUpdate({ target: siteSettings.key, set: { value } });
    }
    return faqs.length ? "FAQs saved." : "FAQs removed.";
  });
}

/** Page Details: H1, text under it, title and meta description of one public page. All empty = back to the page's defaults. */
export async function savePageDetails(_: Result, fd: FormData) {
  return runAndPurge(async (tx, stale) => {
    const path = str(fd.get("path"), 200);
    await knownPage(tx, path);
    // The boxes arrive pre-filled with what the page shows: only what the admin actually changed is an override.
    const changed = (name: string, max: number) => {
      const value = str(fd.get(name), max);
      return value === str(fd.get(`default_${name}`), max) ? "" : value;
    };
    const banner = httpUrl(fd.get("banner")) ?? "";
    const edits = { h1: changed("h1", 200), text: changed("text", 300), title: changed("title", 200), description: changed("description", 300), banner };
    const key = PAGE_KEY + path;
    const [old] = await tx.select({ value: siteSettings.value }).from(siteSettings).where(eq(siteSettings.key, key));
    if (!Object.values(edits).some(Boolean)) await tx.delete(siteSettings).where(eq(siteSettings.key, key));
    else {
      const value = JSON.stringify(edits);
      await tx.insert(siteSettings).values({ key, value }).onConflictDoUpdate({ target: siteSettings.key, set: { value } });
    }
    const oldBanner = parseEdits(old?.value).banner;
    if (oldBanner && oldBanner !== banner) stale.push(...(await unused(tx, [oldBanner])));
    return "Page saved.";
  });
}

export async function setServiceOnHome(_: Result, fd: FormData) {
  return run(async (tx) => {
    must(await tx.update(services).set({ showOnHome: fd.get("show") === "1" }).where(eq(services.id, id(fd))).returning({ id: services.id }));
    return "Updated.";
  });
}

export async function addFeatured(_: Result, fd: FormData) {
  return run(async (tx, inv) => {
    inv.home();
    const photographerId = uuidField(fd, "photographerId");
    const [p] = await tx.select({ s: photographers.status }).from(photographers).where(eq(photographers.id, photographerId)).limit(1);
    if (p?.s !== "approved") reject("Only approved photographers can be featured.");
    const [dup] = await tx.select({ n: count() }).from(homepageFeaturedItems).where(eq(homepageFeaturedItems.photographerId, photographerId));
    if (dup.n) reject("Already featured.");
    const [max] = await tx.select({ m: sql<number>`coalesce(max(${homepageFeaturedItems.sortOrder}), 0)::int` }).from(homepageFeaturedItems);
    await tx.insert(homepageFeaturedItems).values({ photographerId, sortOrder: max.m + 1 });
    return "Added to featured.";
  });
}

export async function setFeaturedActive(_: Result, fd: FormData) {
  return run(async (tx, inv) => {
    inv.home();
    must(await tx.update(homepageFeaturedItems).set({ isActive: fd.get("active") === "1" }).where(eq(homepageFeaturedItems.id, id(fd))).returning({ id: homepageFeaturedItems.id }));
    return "Updated.";
  });
}

export async function deleteFeatured(_: Result, fd: FormData) {
  return run(async (tx, inv) => {
    inv.home();
    must(await tx.delete(homepageFeaturedItems).where(eq(homepageFeaturedItems.id, id(fd))).returning({ id: homepageFeaturedItems.id }));
    return "Removed.";
  });
}

/** Swap with the neighbour, then renumber 1..n so order stays dense even if sort_order values collided. */
export async function moveFeatured(_: Result, fd: FormData) {
  return run(async (tx, inv) => {
    inv.home();
    const rowId = id(fd);
    const dir = fd.get("dir") === "up" ? -1 : 1;
    const list = await tx.select({ id: homepageFeaturedItems.id }).from(homepageFeaturedItems)
      .orderBy(asc(homepageFeaturedItems.sortOrder), asc(homepageFeaturedItems.createdAt));
    const i = list.findIndex((r) => r.id === rowId);
    const j = i + dir;
    if (i < 0 || j < 0 || j >= list.length) return "No change.";
    [list[i], list[j]] = [list[j], list[i]];
    for (const [idx, r] of list.entries()) {
      await tx.update(homepageFeaturedItems).set({ sortOrder: idx + 1 }).where(eq(homepageFeaturedItems.id, r.id));
    }
    return "Order updated.";
  });
}

// ---------- Content (CMS): blog posts and landing pages ----------
const contentStatus = (v: FormDataEntryValue | null): "draft" | "published" => (v === "published" ? "published" : "draft");
/** The editor's JSON, reduced to the rich-text whitelist (lib/rich-text.ts). Raw HTML is never stored. */
const contentDoc = (fd: FormData) => {
  const raw = fd.get("content");
  if (typeof raw === "string" && raw.length > 2_000_000) reject("The content is too long.");
  return sanitizeDoc(raw);
};
const contentSlug = (fd: FormData, fallback: string) => slugify(str(fd.get("slug"), 120) || fallback) || reject("Enter a URL slug.");
const optUuid = (fd: FormData, k: string) => (fd.get(k) ? uuidField(fd, k) : null);
const optPrice = (fd: FormData, k: string) => {
  const s = str(fd.get(k), 12);
  if (!s) return null;
  const n = Number(s);
  return Number.isFinite(n) && n >= 0 && n <= 99_999_999 ? n.toFixed(2) : reject("Enter a valid price.");
};
const seoFields = (fd: FormData) => ({
  seoTitle: str(fd.get("seoTitle"), 200) || null,
  metaDescription: str(fd.get("metaDescription"), 300) || null,
  isIndexable: fd.get("isIndexable") === "on",
});
/** Images a CMS row used: its own image plus the ones inside its content. */
const cmsImages = (img: string | null, content: unknown) => [img, ...docImages(content as RichNode)];

export async function saveBlogPost(_: Result, fd: FormData) {
  let created: string | undefined;
  const res = await runAndPurge(async (tx, stale, inv) => {
    const title = str(fd.get("title"), 200) || reject("Title is required.");
    const v = {
      title,
      slug: contentSlug(fd, title),
      excerpt: str(fd.get("excerpt"), 500) || null,
      authorId: optUuid(fd, "authorId"),
      reviewerId: optUuid(fd, "reviewerId"),
      featuredImageUrl: httpUrl(fd.get("featuredImageUrl")),
      content: contentDoc(fd),
      ...seoFields(fd),
      status: contentStatus(fd.get("status")),
    };
    if (v.status === "published" && docIsEmpty(v.content)) reject("Write some content before publishing.");
    if (isUuid(fd.get("id"))) {
      const [old] = await tx.select({ img: blogPosts.featuredImageUrl, content: blogPosts.content, slug: blogPosts.slug }).from(blogPosts).where(eq(blogPosts.id, id(fd)));
      must(old ? [old] : []);
      inv.blog([old.slug, v.slug]); // the old URL too, in case the slug changed
      await tx.update(blogPosts).set(v).where(eq(blogPosts.id, id(fd)));
      stale.push(...(await unused(tx, cmsImages(old.img, old.content))));
    } else {
      created = (await tx.insert(blogPosts).values(v).returning({ id: blogPosts.id }))[0].id;
      inv.blog([v.slug]);
    }
    return v.status === "published" ? "Saved and published." : "Draft saved.";
  });
  if (res?.ok && created) redirect(`/admin/blog/${created}`);
  return res;
}

export async function setBlogStatus(_: Result, fd: FormData) {
  return run(async (tx, inv) => {
    const status = contentStatus(fd.get("status"));
    const [p] = await tx.select({ content: blogPosts.content, slug: blogPosts.slug }).from(blogPosts).where(eq(blogPosts.id, id(fd)));
    must(p ? [p] : []);
    inv.blog([p.slug]);
    if (status === "published" && docIsEmpty(sanitizeDoc(p.content))) reject("Write some content before publishing.");
    await tx.update(blogPosts).set({ status }).where(eq(blogPosts.id, id(fd)));
    return status === "published" ? "Published." : "Unpublished.";
  });
}

export async function deleteBlogPost(_: Result, fd: FormData) {
  return runAndPurge(async (tx, stale, inv) => {
    const rows = await tx.delete(blogPosts).where(eq(blogPosts.id, id(fd))).returning({ img: blogPosts.featuredImageUrl, content: blogPosts.content, slug: blogPosts.slug });
    must(rows);
    inv.blog([rows[0].slug]);
    stale.push(...(await unused(tx, cmsImages(rows[0].img, rows[0].content))));
    return "Post deleted.";
  });
}

export async function saveLandingPage(_: Result, fd: FormData) {
  let created: string | undefined;
  const res = await runAndPurge(async (tx, stale, inv) => {
    const pageName = name(fd, 200);
    const slug = contentSlug(fd, pageName);
    if (RESERVED_SLUGS.has(slug)) reject(`"/${slug}" is already a page of this site. Choose another URL slug.`);
    const v = {
      name: pageName,
      slug,
      bannerImageUrl: httpUrl(fd.get("bannerImageUrl")),
      bannerHeading: str(fd.get("bannerHeading"), 200) || null,
      bannerSubtitle: str(fd.get("bannerSubtitle"), 500) || null,
      ...seoFields(fd),
      status: contentStatus(fd.get("status")),
      content: contentDoc(fd),
      serviceId: optUuid(fd, "serviceId"),
      stateId: optUuid(fd, "stateId"),
      cityId: optUuid(fd, "cityId"),
      brandId: optUuid(fd, "brandId"),
      modelId: optUuid(fd, "modelId"),
      minPrice: optPrice(fd, "minPrice"),
      maxPrice: optPrice(fd, "maxPrice"),
    };
    if (v.minPrice !== null && v.maxPrice !== null && Number(v.minPrice) > Number(v.maxPrice)) reject("The minimum price cannot be above the maximum price.");
    if (v.cityId && !v.stateId) reject("Choose the state of the city.");
    // City-in-state and model-of-brand are also enforced by a trigger (its message is shown via dbMessage).
    if (isUuid(fd.get("id"))) {
      const [old] = await tx.select({ img: landingPages.bannerImageUrl, content: landingPages.content, slug: landingPages.slug }).from(landingPages).where(eq(landingPages.id, id(fd)));
      must(old ? [old] : []);
      inv.landing([old.slug, v.slug]);
      await tx.update(landingPages).set(v).where(eq(landingPages.id, id(fd)));
      stale.push(...(await unused(tx, cmsImages(old.img, old.content))));
    } else {
      created = (await tx.insert(landingPages).values(v).returning({ id: landingPages.id }))[0].id;
      inv.landing([v.slug]);
    }
    return v.status === "published" ? "Saved and published." : "Draft saved.";
  });
  if (res?.ok && created) redirect(`/admin/landing-pages/${created}`);
  return res;
}

export async function setLandingStatus(_: Result, fd: FormData) {
  return run(async (tx, inv) => {
    const status = contentStatus(fd.get("status"));
    const [pg] = await tx.select({ slug: landingPages.slug }).from(landingPages).where(eq(landingPages.id, id(fd)));
    must(pg ? [pg] : []);
    inv.landing([pg.slug]);
    must(await tx.update(landingPages).set({ status }).where(eq(landingPages.id, id(fd))).returning({ id: landingPages.id }));
    return status === "published" ? "Published." : "Unpublished.";
  });
}

export async function deleteLandingPage(_: Result, fd: FormData) {
  return runAndPurge(async (tx, stale, inv) => {
    const rows = await tx.delete(landingPages).where(eq(landingPages.id, id(fd))).returning({ img: landingPages.bannerImageUrl, content: landingPages.content, slug: landingPages.slug });
    must(rows);
    inv.landing([rows[0].slug]);
    stale.push(...(await unused(tx, cmsImages(rows[0].img, rows[0].content))));
    return "Landing page deleted.";
  });
}

/** Options for the photographer pickers (searchPhotographers checks the admin itself). */
export async function findPhotographers(q: string, approvedOnly: boolean) {
  return searchPhotographers(String(q), approvedOnly === true);
}

export async function logout() {
  const supabase = await createClient();
  await supabase.auth.signOut({ scope: "local" });
  redirect("/login");
}

// ---------- Ranking engine (docs/RANKING_ENGINE.md). A database trigger recalculates the rank on save. ----------
export async function saveRankingRules(_: Result, fd: FormData) {
  return run(async (tx) => {
    for (const { key } of await tx.select({ key: rankingRules.key }).from(rankingRules)) {
      const priority = Number(str(fd.get(`priority:${key}`), 3));
      if (!Number.isInteger(priority) || priority < 1 || priority > 100) reject("Order must be a whole number from 1 to 100.");
      await tx.update(rankingRules).set({ priority, enabled: fd.get(`enabled:${key}`) === "on" }).where(eq(rankingRules.key, key));
    }
    return "Ranking saved.";
  });
}

/** Whole days, India time: from the start of the first day to the end of the last. */
const istDay = (v: FormDataEntryValue | null, end: boolean) => {
  const d = new Date(`${str(v, 10)}T${end ? "23:59:59" : "00:00:00"}+05:30`);
  return Number.isNaN(d.getTime()) ? reject("Enter both dates.") : d;
};

export async function addSponsoredPlacement(_: Result, fd: FormData) {
  return run(async (tx) => {
    const photographerId = isUuid(fd.get("photographerId")) ? (fd.get("photographerId") as string) : reject("Choose a photographer.");
    const serviceId = isUuid(fd.get("serviceId")) ? (fd.get("serviceId") as string) : null;
    const startsAt = istDay(fd.get("from"), false);
    const endsAt = istDay(fd.get("to"), true);
    if (endsAt <= startsAt) reject("The end date must not be before the start date.");
    const priority = Number(str(fd.get("priority"), 3)) || 0;
    if (!Number.isInteger(priority)) reject("Priority must be a whole number.");
    await tx.insert(sponsoredPlacements).values({ photographerId, serviceId, startsAt, endsAt, priority });
    return "Sponsored placement added.";
  });
}

export async function removeSponsoredPlacement(_: Result, fd: FormData) {
  return run(async (tx) => {
    await tx.delete(sponsoredPlacements).where(eq(sponsoredPlacements.id, id(fd)));
    return "Removed.";
  });
}
