"use server";

import { randomUUID } from "node:crypto";
import { revalidatePath } from "next/cache";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { and, count, eq, inArray, sql } from "drizzle-orm";
import {
  cities, packageImages, packages, photographerPhones, photographers, photographerServices,
  portfolioImages, portfolioSegments, services, smartphoneModels, states,
} from "@/db/schema";
import { db } from "@/db";
import { approvePhotographer, dbMessage } from "@/lib/admin";
import { MIN_PRICE, LEVEL_LABEL, readDeliverables, youtubeId, youtubeWatchUrl } from "@/lib/format";
import { isUuid } from "@/lib/admin-data";
import { log } from "@/lib/log";
import { requirePhotographer, asPhotographer, actingTarget, ACTING_COOKIE, completion, LEVELS, MAX_SMARTPHONES, PORTFOLIO_VIDEO_FIELDS, setupPath, type PanelTx } from "@/lib/photographer";
import { Invalidation } from "@/lib/cache-tags";
import { flush, footprintOf } from "@/lib/invalidate";
import { copyKey, deleteKey, keyFromUrl, objectKey, publicUrl, purgeUrls, r2Configured } from "@/lib/r2";
import { createClient } from "@/lib/supabase/server";
import { checkArea } from "@/lib/areas";
import { OTHER_CITY, email as emailOf, passwordOk, phone10, str } from "@/lib/validate";

/** `field` = name of the input the error belongs to; the form shows it under that box. */
export type Result = { ok?: string; error?: string; field?: string; id?: string } | null;

class Rejected extends Error {
  constructor(message: string, readonly field?: string) { super(message); }
}
const reject = (msg: string, field?: string): never => {
  throw new Rejected(msg, field);
};

/** Field error returned (not thrown) after a partial save, so the transaction keeps the valid fields. */
type FieldFailure = { error: string; field?: string };

/**
 * Runs every field check and keeps each valid value plus the first error, so one bad field never discards what the
 * photographer typed in the others. Save `values`, then return `failed(error)` (or the success message).
 */
async function collect<T extends Record<string, () => unknown>>(checks: T) {
  const values: Partial<{ [K in keyof T]: Awaited<ReturnType<T[K]>> }> = {};
  let error: Rejected | null = null;
  for (const key of Object.keys(checks) as (keyof T)[]) {
    try {
      values[key] = (await checks[key]()) as Awaited<ReturnType<T[typeof key]>>;
    } catch (e) {
      if (!(e instanceof Rejected)) throw e;
      error ??= e;
    }
  }
  return { values, error };
}
const failed = (e: Rejected): FieldFailure => ({ error: e.message, field: e.field });

/** Every action: verify photographer first, run under RLS, map errors to a safe message, refresh pages. */
async function run(work: (tx: PanelTx, me: { id: string; status: string }) => Promise<string | { ok: string; id: string } | FieldFailure>): Promise<Result> {
  const inv = new Invalidation();
  try {
    const out = await asPhotographer(async (tx, me) => {
      inv.photographer(await footprintOf(tx, { id: me.id })); // where this photographer shows before the change ...
      const result = await work(tx, me);
      inv.photographer(await footprintOf(tx, { id: me.id })); // ... and after (a service or the location may have changed)
      return result;
    }, true);
    // Only a committed write gets here (a thrown error rolled it back): refresh just this photographer's public pages.
    revalidatePath("/photographer", "layout");
    if (await actingTarget()) revalidatePath("/admin/photographers"); // an admin editing for a photographer sees the change
    await flush(inv, "action");
    return typeof out === "string" ? { ok: out } : out;
  } catch (e) {
    if (e instanceof Rejected) return { error: e.message, field: e.field };
    if ((e as { digest?: string }).digest?.startsWith("NEXT_REDIRECT")) throw e;
    const code = (e as { cause?: { code?: string } }).cause?.code ?? (e as { code?: string }).code;
    if (code === "23505") return { error: "That already exists." };
    const error = dbMessage(e);
    // Unique-number trigger (migration 0053): show the message under the box it is about.
    const number = /^This (phone|WhatsApp) number is already used/.exec(error)?.[1];
    return { error, field: number?.toLowerCase() };
  }
}

/**
 * An admin acting for an approved photographer is the reviewer: their package changes go live without review. While an
 * admin sets up a new (not yet approved) photographer, packages stay unpublished until the setup approves the photographer.
 */
const adminPublishes = async (me: { status: string }) => me.status === "approved" && !!(await actingTarget());

const uuid = (fd: FormData, k: string) => (isUuid(fd.get(k)) ? (fd.get(k) as string) : reject("Invalid selection."));
const phone = (fd: FormData, name: string, label: string, required = false) => {
  const v = fd.get(name);
  if (!str(v, 20)) return required ? reject(`${label} is required.`, name) : null;
  return phone10(v) || reject(`${label} must be a 10-digit mobile number.`, name);
};
const socialUrl = (fd: FormData, name: string, label: string) => {
  const s = str(fd.get(name), 500);
  if (!s) return null;
  let protocol: string;
  try {
    protocol = new URL(s).protocol;
  } catch {
    return reject(`Enter a valid ${label} link.`, name);
  }
  return protocol === "https:" ? s : reject(`${label} link must start with https://`, name);
};
/** Required on every profile save: an https://instagram.com/... link. */
const instagramUrl = (fd: FormData) => {
  const s = socialUrl(fd, "instagramUrl", "Instagram") ?? reject("Instagram link is required.", "instagramUrl");
  return /^(www\.)?instagram\.com$/.test(new URL(s).hostname) ? s : reject("Enter your instagram.com profile link.", "instagramUrl");
};

// ---------- Profile ----------
/**
 * A photographer sets their state / city once: while no city is saved, `choose` validates the form's choice;
 * after that the saved location is kept as is (nothing to write) and only an admin can change it. The DB guard
 * (guard_photographer_privileged_columns) enforces the same rule.
 */
type Location = { stateId: string | null; cityId: string | null; otherCity: string | null };
const lockedOr = async (cur: { cityId: string | null; otherCity: string | null }, choose: () => Promise<Location>) =>
  cur.cityId || cur.otherCity ? {} : choose();

/**
 * State/city from the form, validated (inactive ones only if already saved). `required` = both must be chosen.
 * "Other" in the city select = a place typed in `otherCity` (no city_id until an admin maps it).
 */
async function checkLocation(tx: PanelTx, cur: { stateId: string | null; cityId: string | null }, fd: FormData, required = false): Promise<Location> {
  const stateId = isUuid(fd.get("stateId")) ? (fd.get("stateId") as string) : null;
  if (fd.get("cityId") === OTHER_CITY) {
    if (!stateId) return reject("Choose your state first.", "stateId");
    const place = str(fd.get("otherCity"), 100) || reject("Enter your city or place.", "otherCity");
    const [s] = await tx.select({ active: states.isActive }).from(states).where(eq(states.id, stateId));
    if (!s || (!s.active && cur.stateId !== stateId)) reject("That state is not available.", "stateId");
    return { stateId, cityId: null, otherCity: place };
  }
  const cityId = isUuid(fd.get("cityId")) ? (fd.get("cityId") as string) : null;
  if (required && !stateId) reject("Choose your state.", "stateId");
  if (required && !cityId) reject("Choose your city.", "cityId");
  if (cityId && !stateId) reject("Choose a state first.", "stateId");
  if (stateId) {
    const [s] = await tx.select({ active: states.isActive }).from(states).where(eq(states.id, stateId));
    if (!s || (!s.active && cur.stateId !== stateId)) reject("That state is not available.", "stateId");
  }
  if (cityId) {
    const [c] = await tx.select({ active: cities.isActive, stateId: cities.stateId }).from(cities).where(eq(cities.id, cityId));
    if (!c || c.stateId !== stateId || (!c.active && cur.cityId !== cityId)) reject("That city is not available for the chosen state.", "cityId");
  }
  return { stateId, cityId, otherCity: null };
}

/**
 * Optional area of the photographer's city (the saved one, or the one chosen in this form). Allowed after the location is
 * locked: only state and city are. Wrong choice => an error under the area box.
 */
const areaFor = (tx: PanelTx, cur: { cityId: string | null; areaId: string | null }, fd: FormData) => {
  const chosen = isUuid(fd.get("cityId")) ? (fd.get("cityId") as string) : null;
  return checkArea(tx, cur.cityId ?? chosen, fd.get("areaId"), cur.areaId).catch((e: Error) => reject(e.message, "areaId"));
};

/** Saves the selected smartphone models. Only ACTIVE ones are added/removed; deactivated links stay as history. Returns the new count. */
async function syncModels(tx: PanelTx, me: { id: string }, fd: FormData) {
  const wanted = [...new Set(fd.getAll("modelId").filter(isUuid))] as string[];
  const active = wanted.length
    ? await tx.select({ id: smartphoneModels.id }).from(smartphoneModels).where(and(inArray(smartphoneModels.id, wanted), eq(smartphoneModels.status, "active")))
    : [];
  if (active.length !== wanted.length) reject("One of the selected smartphone models is not available.", "modelId");
  const have = await tx.select({ modelId: photographerPhones.modelId }).from(photographerPhones).where(eq(photographerPhones.photographerId, me.id));
  const haveIds = new Set(have.map((h) => h.modelId));
  const activeHave = have.length
    ? await tx.select({ id: smartphoneModels.id }).from(smartphoneModels).where(and(inArray(smartphoneModels.id, [...haveIds]), eq(smartphoneModels.status, "active")))
    : [];
  // Kept deactivated models count towards the limit too; checked before anything is written.
  if (haveIds.size - activeHave.length + wanted.length > MAX_SMARTPHONES) reject(`Select at most ${MAX_SMARTPHONES} smartphones.`, "modelId");
  const drop = activeHave.map((m) => m.id).filter((m) => !wanted.includes(m));
  if (drop.length) await tx.delete(photographerPhones).where(and(eq(photographerPhones.photographerId, me.id), inArray(photographerPhones.modelId, drop)));
  const add = wanted.filter((m) => !haveIds.has(m));
  if (add.length) await tx.insert(photographerPhones).values(add.map((modelId) => ({ photographerId: me.id, modelId })));
  return haveIds.size - drop.length + add.length;
}

/** Saves every valid field even when another one has an error (that error is returned and shown under its box). */
export async function saveProfile(_: Result, fd: FormData) {
  return run(async (tx, me) => {
    const [cur] = await tx.select().from(photographers).where(eq(photographers.id, me.id));
    if (!cur) reject("Profile not found.");
    const { values: { models, location, areaId, ...next }, error } = await collect({
      businessName: () => str(fd.get("businessName"), 150) || reject("Name is required.", "businessName"),
      phone: () => phone(fd, "phone", "Phone"),
      whatsapp: () => phone(fd, "whatsapp", "WhatsApp"),
      email: () => emailOf(fd.get("email")) || null,
      about: () => str(fd.get("about"), 4000) || null,
      location: () => lockedOr(cur, () => checkLocation(tx, cur, fd)),
      areaId: () => areaFor(tx, cur, fd),
      models: () => syncModels(tx, me, fd),
      instagramUrl: () => instagramUrl(fd),
      youtubeUrl: () => socialUrl(fd, "youtubeUrl", "YouTube"),
      websiteUrl: () => socialUrl(fd, "websiteUrl", "Website"),
    });
    const [[ph], [svc], [pk]] = await Promise.all([
      models === undefined ? tx.select({ n: count() }).from(photographerPhones).where(eq(photographerPhones.photographerId, me.id)) : [{ n: models }],
      tx.select({ n: count() }).from(photographerServices).where(eq(photographerServices.photographerId, me.id)),
      tx.select({ n: count() }).from(packages).where(eq(packages.photographerId, me.id)),
    ]);
    const done = completion({ ...cur, ...next, ...location }, { models: ph.n, services: svc.n, packages: pk.n });
    // status / user_id are not touched here; guard_photographer_privileged_columns also blocks them in the DB.
    await tx.update(photographers).set({ ...next, ...location, ...(areaId !== undefined && { areaId }), isProfileComplete: done.core }).where(eq(photographers.id, me.id));
    return error ? failed(error) : "Profile saved.";
  });
}

// ---------- First-time setup (5 steps; /photographer/setup) ----------
// Each step saves its own fields, then moves to the next step. Valid fields are saved even when another field has an
// error, so a photographer who leaves and comes back finds what they entered; the step only advances when all are valid.
// Step 2 (photos) saves through the image upload.
const nextStep = async (r: Result, step: number) => (r?.ok ? redirect(`${await setupPath()}?step=${step}`) : r);

/** Step 1: name, phone, WhatsApp, state and city (all required). */
export async function saveSetupBasics(_: Result, fd: FormData) {
  const r = await run(async (tx, me) => {
    const [cur] = await tx.select().from(photographers).where(eq(photographers.id, me.id));
    const { values: { location, areaId, ...rest }, error } = await collect({
      businessName: () => str(fd.get("businessName"), 150) || reject("Name is required.", "businessName"),
      phone: () => phone(fd, "phone", "Phone", true),
      whatsapp: () => phone(fd, "whatsapp", "WhatsApp", true),
      location: () => lockedOr(cur, () => checkLocation(tx, cur, fd, true)),
      areaId: () => areaFor(tx, cur, fd),
    });
    const next = { ...rest, ...location, ...(areaId !== undefined && { areaId }) };
    if (Object.keys(next).length) await tx.update(photographers).set(next).where(eq(photographers.id, me.id));
    return error ? failed(error) : "Saved.";
  });
  return nextStep(r, 2);
}

/** Step 3: about text and at least one smartphone. */
export async function saveSetupAbout(_: Result, fd: FormData) {
  const r = await run(async (tx, me) => {
    const { values: { about, models }, error } = await collect({
      about: () => str(fd.get("about"), 4000) || reject("Tell customers a little about yourself.", "about"),
      models: () => syncModels(tx, me, fd),
    });
    if (about) await tx.update(photographers).set({ about }).where(eq(photographers.id, me.id));
    if (error) return failed(error);
    return models! < 1 ? failed(new Rejected("Select at least one smartphone you shoot with.", "modelId")) : "Saved.";
  });
  return nextStep(r, 4);
}

/** Step 4: social links (Instagram required; YouTube and website optional). */
export async function saveSetupSocial(_: Result, fd: FormData) {
  const r = await run(async (tx, me) => {
    const { values, error } = await collect({
      instagramUrl: () => instagramUrl(fd),
      youtubeUrl: () => socialUrl(fd, "youtubeUrl", "YouTube"),
      websiteUrl: () => socialUrl(fd, "websiteUrl", "Website"),
    });
    if (Object.keys(values).length) await tx.update(photographers).set(values).where(eq(photographers.id, me.id));
    return error ? failed(error) : "Saved.";
  });
  return nextStep(r, 5);
}

/** Step 5 done: re-checks steps 1-3 and the first package, submits draft packages for review, opens the dashboard. */
export async function finishSetup(): Promise<Result> {
  const adding = await actingTarget();
  const r =await run(async (tx, me) => {
    const [p] = await tx.select().from(photographers).where(eq(photographers.id, me.id));
    const [[ph], [svc], pkgs] = await Promise.all([
      tx.select({ n: count() }).from(photographerPhones).where(eq(photographerPhones.photographerId, me.id)),
      tx.select({ n: count() }).from(photographerServices).where(eq(photographerServices.photographerId, me.id)),
      tx.select({ id: packages.id, status: packages.status, images: count(packageImages.id) }).from(packages)
        .leftJoin(packageImages, eq(packageImages.packageId, packages.id)).where(eq(packages.photographerId, me.id)).groupBy(packages.id),
    ]);
    const done = completion(p, { models: ph.n, services: svc.n, packages: pkgs.length });
    if (!done.core || !p.profilePhotoUrl || !p.bannerUrl || !p.instagramUrl) reject("Some earlier steps are not finished yet.");
    if (!pkgs.length) reject("Add your first package.");
    const ready = pkgs.filter((k) => (k.status === "draft" || k.status === "rejected") && k.images > 0).map((k) => k.id);
    if (!ready.length && !pkgs.some((k) => k.status === "pending_review" || k.status === "published")) reject("Upload the package banner image first.");
    if (ready.length) await tx.update(packages).set({ status: "pending_review" }).where(and(eq(packages.photographerId, me.id), inArray(packages.id, ready)));
    await tx.update(photographers).set({ onboardingCompleted: true, isProfileComplete: true }).where(eq(photographers.id, me.id));
    if (adding) await approvePhotographer(tx, me.id); // an admin adding the photographer approves it right away (also publishes the package)
    return "Setup complete.";
  });
  if (!r?.ok) return r;
  if (!adding) return redirect("/photographer/dashboard");
  (await cookies()).delete(ACTING_COOKIE);
  return redirect(`/admin/photographers?view=${adding.id}`);
}

const IMAGE_SLOTS = {
  photo: { profilePhotoUrl: null },
  logo: { logoUrl: null },
  banner: { bannerUrl: null },
} as const;
const SLOT_URL = { photo: "profilePhotoUrl", logo: "logoUrl", banner: "bannerUrl" } as const;

/** Clears one profile image (photo / logo / banner) of the caller's own profile, then deletes the stored file. */
export async function removeProfileImage(_: Result, fd: FormData) {
  const urls: string[] = [];
  let owner = "";
  const res = await run(async (tx, me) => {
    owner = me.id;
    const slot = fd.get("slot") as keyof typeof IMAGE_SLOTS;
    if (!Object.hasOwn(IMAGE_SLOTS, slot)) reject("Invalid image.");
    const [cur] = await tx.select({ status: photographers.status, profilePhotoUrl: photographers.profilePhotoUrl, logoUrl: photographers.logoUrl, bannerUrl: photographers.bannerUrl })
      .from(photographers).where(eq(photographers.id, me.id)).for("update");
    if (!cur) reject("Profile not found.");
    if (cur.status === "rejected" || cur.status === "inactive") reject("This account can no longer change profile images.");
    const url = cur[SLOT_URL[slot]];
    if (!url) reject("There is no image to remove.");
    await tx.update(photographers).set(IMAGE_SLOTS[slot]).where(eq(photographers.id, me.id));
    urls.push(url!);
    return "Image removed.";
  });
  if (res?.ok) await purgeUrls(urls, owner);
  return res;
}

// ---------- Services ----------
export async function addService(_: Result, fd: FormData) {
  return run(async (tx, me) => {
    const serviceId = uuid(fd, "serviceId");
    const [s] = await tx.select({ status: services.status }).from(services).where(eq(services.id, serviceId));
    if (!s || s.status !== "active") reject("That service is not available.");
    await tx.insert(photographerServices).values({ photographerId: me.id, serviceId });
    return "Service added.";
  });
}

export async function removeService(_: Result, fd: FormData) {
  return run(async (tx, me) => {
    const serviceId = uuid(fd, "serviceId");
    const [pk] = await tx.select({ n: count() }).from(packages).where(and(eq(packages.photographerId, me.id), eq(packages.serviceId, serviceId)));
    if (pk.n > 0) reject("Delete this service's packages first.");
    await tx.delete(photographerServices).where(and(eq(photographerServices.photographerId, me.id), eq(photographerServices.serviceId, serviceId)));
    return "Service removed.";
  });
}

// ---------- Packages ----------
const parseMoney = (fd: FormData, name: string, label: string) => {
  const n = Number(str(fd.get(name), 12).replace(/,/g, ""));
  return Number.isFinite(n) && n >= MIN_PRICE && n < 100_000_000 ? Math.round(n * 100) / 100 : reject(`Enter ${label} of at least ₹${MIN_PRICE}.`, name);
};
/** Offer (selling) price must be below the base (original) price. Also enforced by DB checks. */
function parsePrices(fd: FormData) {
  const basePrice = parseMoney(fd, "basePrice", "a base price");
  const offerPrice = parseMoney(fd, "offerPrice", "an offer price");
  if (offerPrice >= basePrice) reject("Offer price must be less than the base price.", "offerPrice");
  return { basePrice: basePrice.toFixed(2), offerPrice: offerPrice.toFixed(2) };
}

/** Optional YouTube link, stored as the canonical watch URL. `field` = input name the error is shown under. */
function youtubeField(v: FormDataEntryValue | null, field: string) {
  const raw = str(v, 300);
  if (!raw) return null;
  const id = youtubeId(raw);
  return id ? youtubeWatchUrl(id) : reject("Enter a valid YouTube video link (for example https://www.youtube.com/watch?v=...).", field);
}

/** Optional extra: "yes" = included, "no" = not included, anything else = not specified (null). */
const triState = (v: FormDataEntryValue | null) => (v === "yes" ? true : v === "no" ? false : null);

/**
 * Create (no id) or edit (id) one package. Ownership: service must be the caller's; id must be the caller's.
 * Create with copyFrom = id of one of the caller's published packages of the same service: both prices must differ from
 * it, its banner file is duplicated in R2, and the new package goes straight to admin review.
 */
export async function savePackage(_: Result, fd: FormData) {
  const copied: string[] = []; // R2 keys written for a copy; removed again if the work fails before it finishes
  let finished = false;
  // A copy's banner files are duplicated before the write transaction, which would otherwise stay open (holding a pooled
  // connection and row locks) for as long as storage takes. The new package's id is chosen here for the file keys.
  const newId = randomUUID();
  const staged = new Map<string, string>(); // source image URL -> new key
  const source = fd.get("copyFrom");
  if (!fd.get("id") && isUuid(source) && r2Configured()) {
    const found = await asPhotographer(async (tx, me) => ({
      me: me.id,
      urls: (await tx.select({ url: packageImages.imageUrl }).from(packageImages).innerJoin(packages, eq(packages.id, packageImages.packageId))
        .where(and(eq(packages.id, source), eq(packages.photographerId, me.id), eq(packages.status, "published")))).map((r) => r.url),
    }), true);
    try {
      for (const url of found.urls) {
        const from = keyFromUrl(url);
        if (!from || from.split("/")[1] !== found.me) return { error: "The banner image could not be copied. Use Add package instead." };
        const to = objectKey("packages", found.me, newId);
        copied.push(to); // before the copy: a half-finished one is removed too
        await copyKey(from, to);
        staged.set(url, to);
      }
    } catch (e) {
      await Promise.all(copied.map((k) => deleteKey(k).catch(() => {})));
      log.error("banner copy failed", e);
      return { error: "The banner image could not be copied. Try again." };
    }
  }
  const r = await run(async (tx, me) => {
    const level = fd.get("level");
    if (!LEVELS.includes(level as (typeof LEVELS)[number])) reject("Invalid package level.");
    const serviceId = uuid(fd, "serviceId");
    const [svc] = await tx.select({ name: services.name, slug: services.slug, travel: services.travelStayEnabled, location: services.locationEnabled, makeup: services.makeupEnabled, costume: services.costumeEnabled }).from(services).where(eq(services.id, serviceId));
    if (!svc) reject("Service not found.");
    const values = {
      name: LEVEL_LABEL[level as (typeof LEVELS)[number]], // package names are fixed: Basic / Standard / Premium
      ...parsePrices(fd),
      ...readDeliverables((k) => str(fd.get(k), 6), reject), // reels, edited photos, delivery days: mandatory
      inclusions: str(fd.get("inclusions"), 4000).split("\n").map((l) => l.trim()).filter(Boolean).join("\n") || reject("List what is included.", "inclusions"),
      detailedDescription: str(fd.get("detailedDescription"), 8000) || null,
      travelStayIncluded: svc.travel ? triState(fd.get("travelStayIncluded")) : null,
      locationIncluded: svc.location ? triState(fd.get("locationIncluded")) : null,
      makeupIncluded: svc.makeup ? triState(fd.get("makeupIncluded")) : null,
      costumeIncluded: svc.costume ? triState(fd.get("costumeIncluded")) : null,
    };
    const id = fd.get("id");
    if (id) {
      if (!isUuid(id)) reject("Invalid package.");
      const [cur] = await tx.select({ status: packages.status }).from(packages).where(and(eq(packages.id, id as string), eq(packages.photographerId, me.id)));
      if (!cur) reject("Package not found.");
      if (cur.status === "inactive") reject("This package was deactivated by an admin.");
      // Editing a live package sends it back to admin review (hidden until approved again), except when an admin edits it.
      const live = cur.status === "published" && !(await adminPublishes(me));
      const rows = await tx.update(packages).set(live ? { ...values, status: "pending_review" } : values)
        .where(and(eq(packages.id, id as string), eq(packages.photographerId, me.id))).returning({ id: packages.id });
      if (!rows.length) reject("Package not found.");
      return live ? "Package saved and sent for approval." : "Package saved.";
    }
    const [have] = await tx.select({ id: packages.id }).from(packages).where(and(eq(packages.photographerId, me.id), eq(packages.serviceId, serviceId), eq(packages.level, level as (typeof LEVELS)[number])));
    if (have) reject(`You already have a ${level} package for this service.`);
    const copyFrom = fd.get("copyFrom");
    let srcImages: { imageUrl: string; altText: string | null; sortOrder: number }[] = [];
    if (copyFrom) {
      if (!isUuid(copyFrom)) reject("Invalid package to copy.");
      const [src] = await tx.select({ serviceId: packages.serviceId, status: packages.status, basePrice: packages.basePrice, offerPrice: packages.offerPrice })
        .from(packages).where(and(eq(packages.id, copyFrom as string), eq(packages.photographerId, me.id)));
      if (!src || src.serviceId !== serviceId || src.status !== "published") reject("You can only copy a published package of this service.");
      if (Number(values.basePrice) === Number(src.basePrice)) reject("Change the base price. It must differ from the package you copied.", "basePrice");
      if (Number(values.offerPrice) === Number(src.offerPrice)) reject("Change the offer price. It must differ from the package you copied.", "offerPrice");
      srcImages = await tx.select({ imageUrl: packageImages.imageUrl, altText: packageImages.altText, sortOrder: packageImages.sortOrder })
        .from(packageImages).where(eq(packageImages.packageId, copyFrom as string));
      if (!srcImages.length) reject("The package you copied has no banner image. Use Add package instead.");
      if (!r2Configured()) reject("Image storage is not configured.");
    }
    const [created] = await tx.insert(packages).values({ ...values, ...(copyFrom ? { id: newId } : {}), price: values.offerPrice, photographerId: me.id, serviceId, level: level as (typeof LEVELS)[number], status: "draft" }).returning({ id: packages.id });
    // First package of a service opens that service's portfolio (slug = service slug, as the public page expects).
    await tx.insert(portfolioSegments).values({ photographerId: me.id, name: svc.name, slug: svc.slug }).onConflictDoNothing();
    if (!copyFrom) return { ok: "Package created as a draft.", id: created.id };

    for (const img of srcImages) {
      // Staged above; missing only if the banner was replaced in between.
      const to = staged.get(img.imageUrl) ?? reject("The banner of the copied package just changed. Try again.");
      await tx.insert(packageImages).values({ packageId: created.id, imageUrl: publicUrl(to), altText: img.altText, sortOrder: img.sortOrder });
    }
    // The banner is in place (the DB requires one), so the copy goes to admin review right away, or live when an admin made it.
    const publish = await adminPublishes(me);
    await tx.update(packages).set({ status: publish ? "published" : "pending_review" }).where(and(eq(packages.id, created.id), eq(packages.photographerId, me.id)));
    finished = true;
    return { ok: publish ? "Package copied and published." : "Package copied and sent for review.", id: created.id };
  });
  // Work failed before it finished: the transaction rolled back, so no row points at the copied files. A failure after
  // that (a lost COMMIT reply) keeps them; scripts/r2-orphans.mjs sweeps any that end up unreferenced.
  if (!r?.ok && !finished) await Promise.all(copied.map((k) => deleteKey(k).catch(() => {})));
  return r;
}

const PACKAGE_MOVES = {
  submit: { from: ["draft", "rejected"], to: "pending_review" },
  withdraw: { from: ["pending_review"], to: "draft" },
} as const;

/** submit = draft/rejected → pending_review (DB requires a banner image); withdraw = pending_review → draft. Never publishes. */
export async function movePackage(_: Result, fd: FormData) {
  return run(async (tx, me) => {
    const move = PACKAGE_MOVES[fd.get("move") as keyof typeof PACKAGE_MOVES] ?? reject("Invalid action.");
    const id = uuid(fd, "id");
    const [cur] = await tx.select({ status: packages.status }).from(packages).where(and(eq(packages.id, id), eq(packages.photographerId, me.id)));
    if (!cur) reject("Package not found.");
    if (!(move.from as readonly string[]).includes(cur.status)) reject("That package cannot be moved from its current status.");
    await tx.update(packages).set({ status: move.to }).where(and(eq(packages.id, id), eq(packages.photographerId, me.id)));
    return move.to === "pending_review" ? "Submitted for review." : "Moved back to draft.";
  });
}

/** Hide a live package from the public site (published to paused) or show it again. Needs no review: an admin already approved it. */
export async function setPackageVisible(_: Result, fd: FormData) {
  return run(async (tx, me) => {
    const show = fd.get("show") === "yes";
    const rows = await tx.update(packages).set({ status: show ? "published" : "paused" })
      .where(and(eq(packages.id, uuid(fd, "id")), eq(packages.photographerId, me.id), eq(packages.status, show ? "paused" : "published")))
      .returning({ id: packages.id });
    if (!rows.length) reject("That package cannot be changed right now.");
    return show ? "Package is visible on the website." : "Package hidden from the website.";
  });
}

/** Same for every package of one service at once: "Pause service" hides its live packages, "Resume service" shows them again. */
export async function setServiceVisible(_: Result, fd: FormData) {
  return run(async (tx, me) => {
    const show = fd.get("show") === "yes";
    const rows = await tx.update(packages).set({ status: show ? "published" : "paused" })
      .where(and(eq(packages.serviceId, uuid(fd, "serviceId")), eq(packages.photographerId, me.id), eq(packages.status, show ? "paused" : "published")))
      .returning({ id: packages.id });
    if (!rows.length) reject(show ? "No paused packages to show." : "No live packages to hide.");
    return show ? "Service is visible on the website." : "Service hidden from the website.";
  });
}

/**
 * The photographer deactivates their own account: profile, packages and portfolio disappear from the public site, and
 * only an admin can reactivate it. Runs on the server-only connection because status is admin-only for the photographer's
 * own database role. Approved accounts only, so an admin's "Reactivate" can never skip the approval of a pending one.
 */
export async function deactivateAccount(_: Result, fd: FormData): Promise<Result> {
  if (str(fd.get("confirm"), 20) !== "deactivate") return { error: "Type deactivate to confirm.", field: "confirm" };
  const user = await requirePhotographer(true);
  const [mine] = await db.select({ id: photographers.id }).from(photographers).where(eq(photographers.userId, user.id)).limit(1);
  const inv = new Invalidation().photographer(mine ? await footprintOf(db, { id: mine.id }) : null);
  try {
    const rows = await db.update(photographers).set({ status: "inactive" })
      .where(and(eq(photographers.userId, user.id), eq(photographers.status, "approved"))).returning({ id: photographers.id });
    if (!rows.length) return { error: "Only an approved account can be deactivated. Contact us for help." };
  } catch (e) {
    return { error: dbMessage(e) };
  }
  revalidatePath("/photographer", "layout");
  await flush(inv, "action");
  redirect("/photographer/deactivated");
}

export async function deletePackage(_: Result, fd: FormData) {
  const urls: string[] = [];
  let owner = "";
  const res = await run(async (tx, me) => {
    owner = me.id;
    const id = uuid(fd, "id");
    const [cur] = await tx.select({ status: packages.status }).from(packages).where(and(eq(packages.id, id), eq(packages.photographerId, me.id)));
    if (!cur) reject("Package not found.");
    if (cur.status === "inactive") reject("Deactivated packages are kept for history and cannot be deleted.");
    urls.push(...(await tx.select({ u: packageImages.imageUrl }).from(packageImages).where(eq(packageImages.packageId, id))).map((r) => r.u));
    await tx.delete(packages).where(and(eq(packages.id, id), eq(packages.photographerId, me.id)));
    return "Package deleted.";
  });
  if (res?.ok) await purgeUrls(urls, owner); // files go only after the DB delete committed
  return res;
}

export async function deletePackageImage(_: Result, fd: FormData) {
  const urls: string[] = [];
  let owner = "";
  const res = await run(async (tx, me) => {
    owner = me.id;
    const id = uuid(fd, "id");
    const [img] = await tx
      .select({ packageId: packageImages.packageId, status: packages.status, url: packageImages.imageUrl })
      .from(packageImages)
      .innerJoin(packages, eq(packages.id, packageImages.packageId))
      .where(and(eq(packageImages.id, id), eq(packages.photographerId, me.id)));
    if (!img) reject("Image not found.");
    if (img.status === "inactive") reject("This package was deactivated by an admin.");
    // DB trigger refuses to remove the last image of a live package.
    await tx.delete(packageImages).where(eq(packageImages.id, id));
    urls.push(img.url);
    return "Image removed.";
  });
  if (res?.ok) await purgeUrls(urls, owner);
  return res;
}

// ---------- Portfolio (one per service; segments are created with the service's first package) ----------
/** Up to 3 YouTube videos per service portfolio; empty boxes are skipped, repeats kept once. */
export async function savePortfolioVideos(_: Result, fd: FormData) {
  return run(async (tx, me) => {
    const urls = PORTFOLIO_VIDEO_FIELDS.flatMap((f) => youtubeField(fd.get(f), f) ?? []);
    const videoUrls = [...new Set(urls)];
    const rows = await tx.update(portfolioSegments).set({ videoUrls })
      .where(and(eq(portfolioSegments.id, uuid(fd, "id")), eq(portfolioSegments.photographerId, me.id))).returning({ id: portfolioSegments.id });
    if (!rows.length) reject("Portfolio not found.");
    return "Videos saved.";
  });
}

export async function deletePortfolioImage(_: Result, fd: FormData) {
  const urls: string[] = [];
  let owner = "";
  const res = await run(async (tx, me) => {
    owner = me.id;
    const id = uuid(fd, "id");
    const [img] = await tx
      .select({ id: portfolioImages.id, status: portfolioImages.status, url: portfolioImages.imageUrl })
      .from(portfolioImages)
      .innerJoin(portfolioSegments, eq(portfolioSegments.id, portfolioImages.segmentId))
      .where(and(eq(portfolioImages.id, id), eq(portfolioSegments.photographerId, me.id)));
    if (!img) reject("Image not found.");
    if (img.status === "inactive") reject("Deactivated images are kept for history.");
    await tx.delete(portfolioImages).where(eq(portfolioImages.id, id));
    urls.push(img.url);
    return "Image deleted.";
  });
  if (res?.ok) await purgeUrls(urls, owner);
  return res;
}

// ---------- Account ----------
export async function updateAccountEmail(_: Result, fd: FormData) {
  await requirePhotographer(true);
  const next = emailOf(fd.get("email"));
  if (!next) return { error: "Enter a valid email address." };
  const supabase = await createClient();
  const { error } = await supabase.auth.updateUser({ email: next });
  return error ? { error: "Could not update the email. Try a different address." } : { ok: "Check your new inbox to confirm the change." };
}

export async function changePassword(_: Result, fd: FormData) {
  const user = await requirePhotographer(true);
  const current = fd.get("current");
  const next = fd.get("next");
  if (typeof current !== "string" || !current) return { error: "Enter your current password." };
  if (!passwordOk(next)) return { error: "New password must be 8-72 characters." };
  if (next !== fd.get("confirm")) return { error: "Passwords do not match." };
  if (next === current) return { error: "Choose a different password." };
  const supabase = await createClient();
  const { error: badCurrent } = await supabase.auth.signInWithPassword({ email: user.email ?? "", password: current });
  if (badCurrent) return { error: "Current password is incorrect." };
  const { error } = await supabase.auth.updateUser({ password: next });
  return error ? { error: "Could not update the password. Choose a different one." } : { ok: "Password changed." };
}

// ---------- Reviews ----------
/** Sets, edits or (empty text) removes the reply on one review of this photographer's profile. The SQL function checks ownership. */
export async function replyToReview(_: Result, fd: FormData): Promise<Result> {
  return run(async (tx) => {
    const reviewId = uuid(fd, "id");
    const raw = fd.get("reply");
    if (typeof raw === "string" && raw.trim().length > 1000) reject("Reply is too long (max 1000 characters).", "reply");
    const reply = str(raw, 1000);
    await tx.execute(sql`select public.reply_to_review(${reviewId}::uuid, ${reply})`);
    return reply ? "Reply saved." : "Reply removed.";
  });
}

export async function logout() {
  const supabase = await createClient();
  await supabase.auth.signOut({ scope: "local" });
  redirect("/photographer/login");
}
