import "server-only";
import { randomBytes } from "node:crypto";
import ExcelJS from "exceljs";
import { and, count, eq, sql } from "drizzle-orm";
import { areas, cities, packageImages, packages, photographerPhones, photographers, photographerServices, services, smartphoneBrands, smartphoneModels, states } from "@/db/schema";
import { withUser } from "@/db/with-user";
import { approvePhotographer, dbMessage, slugify } from "@/lib/admin";
import { DELIVERABLES, LEVELS, LEVEL_LABEL, MIN_PRICE, wholeNumber, youtubeId, youtubeWatchUrl, type Level } from "@/lib/format";
import { email, phone10 } from "@/lib/validate";
import { UnsafeArchive, assertSafeXlsx } from "@/lib/zip-guard";

/**
 * Excel bulk import of photographers (Photographers / Packages sheets, linked by Email; a photographer's services are one comma-separated cell).
 * Everything is validated first; each valid photographer is then written in ONE transaction (login, profile, services,
 * packages), so a failure leaves nothing behind for that photographer. Imported photographers stay `pending` and
 * packages `draft`: nothing here approves or publishes. Existing emails are skipped, never updated.
 */

export const MAX_IMPORT_PHOTOGRAPHERS = 100;
export const MAX_IMPORT_BYTES = 1024 * 1024; // Next's default Server Action body limit
/**
 * No new photographer is started after this long, so one request stays well inside the host's function time limit
 * (production: Vercel, database in another region, so about a second per photographer). The rest are reported as
 * "not processed"; uploading the same file again skips the finished ones and continues.
 */
export const MAX_IMPORT_MS = 40_000;
const MAX_SHEET_ROWS = 5000;

export const PHOTOGRAPHER_HEADERS = ["Email", "Business Name", "Phone", "WhatsApp", "State", "City", "Area", "Services", "Smartphones", "About", "Instagram URL", "YouTube URL", "Website URL"] as const;
export const PACKAGE_HEADERS = ["Email", "Service", "Level", "Base Price", "Offer Price", "Inclusions", "Short Description", "Detailed Description", "YouTube URL", "Travel/Stay", "Location", "Makeup", "Costume", "Reels", "Edited Photos", "Delivery Days"] as const;
const REQUIRED = {
  // Everything the photographer setup form makes mandatory that a spreadsheet can carry (images are added in the panel).
  Photographers: ["Email", "Business Name", "Phone", "WhatsApp", "State", "City", "Services", "Smartphones", "About", "Instagram URL"],
  Packages: ["Email", "Service", "Level", "Base Price", "Offer Price", "Inclusions", "Reels", "Edited Photos", "Delivery Days"],
} as const;

export type ImportError = { sheet: string; row: number; column: string; message: string };
/**
 * held: the file has errors, so nothing was imported yet. awaiting: how many photographers are valid. The admin may
 * re-submit with skipInvalid to import just those (the photographers with errors are left out).
 */
/** One row of the Photographers sheet as the admin sees it: will it be imported, is it a duplicate, or does it have errors. */
export type PreviewRow = { row: number; email: string; name: string; status: "valid" | "exists" | "error" | "imported" | "waiting"; messages: string[] };
export type ImportReport = {
  imported: number; skipped: number; failed: number; deferred: number; awaiting: number; held: boolean;
  /** True for a check-only run (dryRun): nothing was written. */
  preview: boolean;
  /** Every Photographers row with its outcome. */
  rows: PreviewRow[];
  /** Errors that belong to no Photographers row (e.g. a package row whose email is not on the Photographers sheet). */
  other: ImportError[];
  errors: ImportError[];
};
const stopped = (errors: ImportError[]): ImportReport => ({ imported: 0, skipped: 0, failed: 0, deferred: 0, awaiting: 0, held: false, preview: false, rows: [], other: errors, errors });

type Cells = Record<string, string>;
type Row = { row: number; v: Cells };
type PhotographerRow = { row: number; email: string; name: string; phone: string | null; whatsapp: string | null; stateId: string; cityId: string; areaId: string | null; about: string | null; instagramUrl: string | null; youtubeUrl: string | null; websiteUrl: string | null };
type PackageRow = { row: number; serviceId: string; level: Level; basePrice: string; offerPrice: string; inclusions: string; shortDescription: string | null; detailedDescription: string | null; youtubeUrl: string | null; extras: (boolean | null)[]; reelsCount: number; editedPhotosCount: number; deliveryDays: number };
type Plan = { p: PhotographerRow; serviceIds: string[]; modelIds: string[]; packages: PackageRow[] };

// ---------- reading the workbook ----------

/** Text of a cell whatever Excel stored: text, number, rich text, hyperlink or formula result. */
function cellText(v: ExcelJS.CellValue): string {
  if (v == null) return "";
  if (typeof v === "string") return v.trim();
  if (typeof v === "number" || typeof v === "boolean") return String(v);
  if (v instanceof Date) return v.toISOString();
  if ("richText" in v) return v.richText.map((t) => t.text).join("").trim();
  if ("hyperlink" in v) return String(v.text ?? v.hyperlink ?? "").trim();
  if ("result" in v) return v.result == null ? "" : cellText(v.result as ExcelJS.CellValue);
  return "";
}

/** Rows of one sheet keyed by header; null (and an error) when the sheet or a required header is missing. */
function readSheet(wb: ExcelJS.Workbook, name: keyof typeof REQUIRED, headers: readonly string[], errors: ImportError[]): Row[] | null {
  const ws = wb.getWorksheet(name);
  if (!ws) { errors.push({ sheet: name, row: 1, column: "—", message: `Sheet "${name}" is missing.` }); return null; }
  const col = new Map<string, number>();
  ws.getRow(1).eachCell((c, n) => { col.set(cellText(c.value).toLowerCase(), n); });
  const missing = REQUIRED[name].filter((h) => !col.has(h.toLowerCase()));
  if (missing.length) { missing.forEach((h) => errors.push({ sheet: name, row: 1, column: h, message: `Column "${h}" is missing.` })); return null; }
  if (ws.rowCount > MAX_SHEET_ROWS) { errors.push({ sheet: name, row: 1, column: "—", message: `Too many rows (maximum ${MAX_SHEET_ROWS}).` }); return null; }
  const rows: Row[] = [];
  for (let r = 2; r <= ws.rowCount; r++) {
    const v: Cells = {};
    for (const h of headers) { const n = col.get(h.toLowerCase()); v[h] = n ? cellText(ws.getRow(r).getCell(n).value) : ""; }
    if (Object.values(v).some(Boolean)) rows.push({ row: r, v });
  }
  return rows;
}

// ---------- cell rules (mirror the Admin / panel forms; see src/app/admin/actions.ts and the panel savePackage) ----------

class Bad extends Error { constructor(public column: string, message: string) { super(message); } }
const bad = (column: string, message: string): never => { throw new Bad(column, message); };

const text = (v: string, column: string, max: number, required = false) => {
  if (!v) return required ? bad(column, "Required.") : null;
  return v.length > max ? bad(column, `At most ${max} characters.`) : v;
};
const mobile = (v: string, column: string, required = false) => {
  if (!v) return required ? bad(column, "Required.") : null;
  return phone10(v) || bad(column, "Must be a 10-digit mobile number starting 6-9.");
};
const httpUrl = (v: string, column: string) => {
  if (!v) return null;
  const u = URL.parse(v);
  return u && (u.protocol === "https:" || u.protocol === "http:") && v.length <= 2000 ? v : bad(column, "Enter a valid http:// or https:// URL.");
};
const watchUrl = (v: string, column: string) => {
  if (!v) return null;
  const id = youtubeId(v);
  return id ? youtubeWatchUrl(id) : bad(column, "Enter a valid YouTube video link.");
};
const triState = (v: string, column: string) => {
  const s = v.toLowerCase();
  return !s ? null : s === "yes" ? true : s === "no" ? false : bad(column, 'Use "yes", "no" or leave blank.');
};
const money = (v: string, column: string) => {
  if (!v) return bad(column, "Required.");
  const n = Number(v.replace(/,/g, ""));
  return Number.isFinite(n) && n >= MIN_PRICE && n < 100_000_000 ? Math.round(n * 100) / 100 : bad(column, `Enter an amount of at least ₹${MIN_PRICE}.`);
};
const whole = (v: string, column: string, min: number, max: number) => wholeNumber(v, min, max) ?? bad(column, v ? `Enter a whole number from ${min} to ${max}.` : "Required.");
const last10 = (v: string | null) => (v ?? "").replace(/\D/g, "").slice(-10);

const inList = (xs: string[]) => sql.join(xs.map((x) => sql`${x}`), sql`, `);
type Tx = Parameters<Parameters<typeof withUser>[1]>[0];

/** Runs one cell rule; a failed rule is recorded against its column, and the row is marked bad. */
function collector(sheet: string, row: number, owner: string, errors: ImportError[], blocked: Set<string>) {
  return <T>(f: () => T): T | undefined => {
    try { return f(); } catch (e) {
      if (!(e instanceof Bad)) throw e;
      errors.push({ sheet, row, column: e.column, message: e.message });
      if (owner) blocked.add(owner);
      return undefined;
    }
  };
}

// ---------- validate + import ----------

export async function importWorkbook(adminId: string, file: Buffer, opts: { budgetMs?: number; skipInvalid?: boolean; dryRun?: boolean } = {}): Promise<ImportReport> {
  const errors: ImportError[] = [];
  const wb = new ExcelJS.Workbook();
  try {
    assertSafeXlsx(file); // bounded inflate of every entry first; nothing is unpacked by the library until this passes
    await wb.xlsx.load(file as unknown as ExcelJS.Buffer);
  } catch (e) {
    return stopped([{ sheet: "—", row: 0, column: "—", message: e instanceof UnsafeArchive ? e.message : "Not a readable .xlsx workbook." }]);
  }
  const pRows = readSheet(wb, "Photographers", PHOTOGRAPHER_HEADERS, errors);
  const kRows = readSheet(wb, "Packages", PACKAGE_HEADERS, errors);
  if (!pRows || !kRows) return stopped(errors);
  if (pRows.length > MAX_IMPORT_PHOTOGRAPHERS) {
    return stopped([{ sheet: "Photographers", row: 1, column: "—", message: `${pRows.length} photographers; the limit is ${MAX_IMPORT_PHOTOGRAPHERS} per file.` }]);
  }

  // Reference data and existing photographers, read once.
  const ref = await withUser(adminId, async (tx) => {
    const mails = pRows.map((r) => email(r.v.Email)).filter(Boolean);
    const numbers = [...new Set(pRows.flatMap((r) => [last10(r.v.Phone), last10(r.v.WhatsApp)]).filter((n) => n.length === 10))];
    return {
      states: await tx.select({ id: states.id, slug: states.slug }).from(states),
      models: await tx.select({ id: smartphoneModels.id, name: smartphoneModels.name, brand: smartphoneBrands.name, active: sql<boolean>`${smartphoneModels.status} = 'active' and ${smartphoneBrands.status} = 'active'` })
        .from(smartphoneModels).innerJoin(smartphoneBrands, eq(smartphoneBrands.id, smartphoneModels.brandId)),
      cities: await tx.select({ id: cities.id, stateId: cities.stateId, slug: cities.slug }).from(cities),
      // Only areas of enabled cities can be imported (the same rule as the forms).
      areas: await tx.select({ id: areas.id, cityId: areas.cityId, slug: areas.slug }).from(areas).innerJoin(cities, eq(cities.id, areas.cityId)).where(eq(cities.isActive, true)),
      services: await tx.select({ id: services.id, slug: services.slug, name: services.name, status: services.status, travel: services.travelStayEnabled, location: services.locationEnabled, makeup: services.makeupEnabled, costume: services.costumeEnabled }).from(services),
      // Emails that already belong to any login (customer, photographer, ...): one email, one account.
      logins: new Set((mails.length ? await tx.execute<{ e: string }>(sql`select e from public.admin_existing_emails(array[${inList(mails)}]::text[]) as e`) : []).map((r) => r.e)),
      existing: new Set((mails.length ? await tx.execute<{ e: string }>(sql`select lower(email) as e from ${photographers} where lower(email) in (${inList(mails)})`) : []).map((r) => r.e)),
      usedNumbers: new Set((numbers.length ? await tx.execute<{ n: string }>(sql`select n from ${photographers} p, lateral unnest(array[right(regexp_replace(p.phone, '\D', '', 'g'), 10), right(regexp_replace(p.whatsapp, '\D', '', 'g'), 10)]) as n where n in (${inList(numbers)})`) : []).map((r) => r.n)),
    };
  });
  const stateBySlug = new Map(ref.states.map((s) => [s.slug, s.id]));
  const cityBySlug = new Map(ref.cities.map((c) => [`${c.stateId}/${c.slug}`, c.id]));
  const areaBySlug = new Map(ref.areas.map((a) => [`${a.cityId}/${a.slug}`, a.id]));
  const serviceBySlug = new Map<string, (typeof ref.services)[number]>();
  for (const s of ref.services) { serviceBySlug.set(slugify(s.name), s); serviceBySlug.set(s.slug, s); }

  const blocked = new Set<string>(); // emails whose photographer has at least one error
  const plans = new Map<string, Plan>();
  const seenRows = new Map<string, number>();
  const numberOwner = new Map<string, string>(); // phone digits -> email that uses it in this file

  // Smartphones are matched by "Brand Model" (as on the Lists sheet), or by the model name alone when only one brand has it.
  const modelByFull = new Map(ref.models.map((m) => [slugify(`${m.brand} ${m.name}`), m]));
  const modelsByName = new Map<string, (typeof ref.models)[number][]>();
  for (const m of ref.models) modelsByName.set(slugify(m.name), [...(modelsByName.get(slugify(m.name)) ?? []), m]);
  const lookupModel = (name: string) => {
    const key = slugify(name);
    const byName = modelsByName.get(key) ?? [];
    const found = modelByFull.get(key) ?? (byName.length === 1 ? byName[0] : undefined);
    return byName.length > 1 && !modelByFull.has(key) ? bad("Smartphones", `"${name}" matches more than one brand. Write it as Brand Model.`)
      : !found ? bad("Smartphones", `Smartphone "${name}" not found. Use Brand Model as on the Lists sheet.`)
      : !found.active ? bad("Smartphones", `Smartphone "${name}" is not active.`) : found;
  };
  const lookupService = (name: string, column: string) => {
    const found = serviceBySlug.get(slugify(name));
    return !name ? bad(column, "Required.") : !found ? bad(column, `Service "${name}" not found.`) : found.status !== "active" ? bad(column, `Service "${name}" is not active.`) : found;
  };

  for (const { row, v } of pRows) {
    const mail = email(v.Email);
    const fail = collector("Photographers", row, mail, errors, blocked);
    if (!mail) { fail(() => bad("Email", v.Email ? "Enter a valid email address." : "Required.")); continue; }
    if (ref.existing.has(mail)) { continue; }
    if (ref.logins.has(mail)) { fail(() => bad("Email", "This email already belongs to another account (for example a customer). An email can be used by only one account.")); continue; }
    if (seenRows.has(mail)) {
      errors.push({ sheet: "Photographers", row, column: "Email", message: `Duplicate of row ${seenRows.get(mail)}. Both rows are skipped.` });
      blocked.add(mail);
      continue;
    }
    seenRows.set(mail, row);
    const name = fail(() => text(v["Business Name"], "Business Name", 150, true));
    const phone = fail(() => mobile(v.Phone, "Phone", true));
    const whatsapp = fail(() => mobile(v.WhatsApp, "WhatsApp", true));
    for (const [column, n] of [["Phone", phone], ["WhatsApp", whatsapp]] as const) {
      if (!n) continue;
      const other = numberOwner.get(n);
      if (other && other !== mail) fail(() => bad(column, `Same number as ${other} in this file.`));
      else if (ref.usedNumbers.has(n)) fail(() => bad(column, "This number is already used by another photographer."));
      numberOwner.set(n, mail);
    }
    const stateId = v.State ? stateBySlug.get(slugify(v.State)) : undefined;
    if (!stateId) fail(() => bad("State", v.State ? `State "${v.State}" not found.` : "Required."));
    const cityId = stateId && v.City ? cityBySlug.get(`${stateId}/${slugify(v.City)}`) : undefined;
    if (stateId && !cityId) fail(() => bad("City", v.City ? `City "${v.City}" not found in ${v.State}.` : "Required."));
    // Area is optional; when given it must be an area of that (enabled) city.
    const areaId = cityId && v.Area ? areaBySlug.get(`${cityId}/${slugify(v.Area)}`) : undefined;
    if (cityId && v.Area && !areaId) fail(() => bad("Area", `Area "${v.Area}" not found in ${v.City}.`));
    // Services: one comma-separated cell, one service per comma ("Wedding, Portrait").
    const serviceIds: string[] = [];
    for (const name of v.Services.split(",").map((x) => x.trim()).filter(Boolean)) {
      const svc = fail(() => lookupService(name, "Services"));
      if (!svc) continue;
      if (serviceIds.includes(svc.id)) fail(() => bad("Services", `"${name}" is listed twice.`));
      else serviceIds.push(svc.id);
    }
    if (!serviceIds.length && v.Services.trim() === "") fail(() => bad("Services", "Every photographer needs at least one valid service."));
    else if (!serviceIds.length) fail(() => bad("Services", "No valid service. Every photographer needs at least one."));
    // Smartphones: same one-cell rule, one comma = one smartphone ("Apple iPhone 15, Samsung Galaxy S24").
    const modelIds: string[] = [];
    for (const name of v.Smartphones.split(",").map((x) => x.trim()).filter(Boolean)) {
      const model = fail(() => lookupModel(name));
      if (!model) continue;
      if (modelIds.includes(model.id)) fail(() => bad("Smartphones", `"${name}" is listed twice.`));
      else modelIds.push(model.id);
    }
    if (!modelIds.length) fail(() => bad("Smartphones", "Add at least one smartphone."));
    const about = fail(() => text(v.About, "About", 5000, true));
    const instagramUrl = fail(() => {
      const u = httpUrl(v["Instagram URL"], "Instagram URL") ?? bad("Instagram URL", "Required.");
      return /^(www\.)?instagram\.com$/.test(new URL(u).hostname) ? u : bad("Instagram URL", "Enter the instagram.com profile link.");
    });
    const youtubeUrl = fail(() => httpUrl(v["YouTube URL"], "YouTube URL"));
    const websiteUrl = fail(() => httpUrl(v["Website URL"], "Website URL"));
    plans.set(mail, { p: { row, email: mail, name: name ?? "", phone: phone ?? null, whatsapp: whatsapp ?? null, stateId: stateId ?? "", cityId: cityId ?? "", areaId: areaId ?? null, about: about ?? null, instagramUrl: instagramUrl ?? null, youtubeUrl: youtubeUrl ?? null, websiteUrl: websiteUrl ?? null }, serviceIds, modelIds, packages: [] });
  }

  /** Looks up the plan of a child row; rows of existing (skipped) or unknown photographers are not errors of their own. */
  const planOf = (sheet: string, row: number, v: Cells) => {
    const mail = email(v.Email);
    if (!mail) { errors.push({ sheet, row, column: "Email", message: v.Email ? "Enter a valid email address." : "Required." }); return null; }
    if (ref.existing.has(mail) || ref.logins.has(mail)) return null;
    const plan = plans.get(mail);
    if (!plan) { errors.push({ sheet, row, column: "Email", message: "No photographer with this email on the Photographers sheet." }); return null; }
    return plan;
  };
  const seenPackages = new Set<string>();
  for (const { row, v } of kRows) {
    const plan = planOf("Packages", row, v);
    if (!plan) continue;
    const fail = collector("Packages", row, plan.p.email, errors, blocked);
    const s = fail(() => lookupService(v.Service, "Service"));
    if (s && !plan.serviceIds.includes(s.id)) fail(() => bad("Service", "Add this service to this photographer's Services cell on the Photographers sheet first."));
    const level = fail(() => (LEVELS.includes(v.Level.toLowerCase() as Level) ? (v.Level.toLowerCase() as Level) : bad("Level", "Use basic, standard or premium.")));
    const base = fail(() => money(v["Base Price"], "Base Price"));
    const offer = fail(() => money(v["Offer Price"], "Offer Price"));
    if (base != null && offer != null && offer >= base) fail(() => bad("Offer Price", "Must be less than the base price."));
    const inclusions = fail(() => v.Inclusions.split(/[\n;]/).map((l) => l.trim()).filter(Boolean).join("\n") || bad("Inclusions", "Required."));
    if (inclusions && inclusions.length > 4000) fail(() => bad("Inclusions", "At most 4000 characters."));
    const short = fail(() => text(v["Short Description"], "Short Description", 300));
    const detailed = fail(() => text(v["Detailed Description"], "Detailed Description", 8000));
    const yt = fail(() => watchUrl(v["YouTube URL"], "YouTube URL"));
    const [reels, photos, days] = DELIVERABLES.map((d, i) => { const col = ["Reels", "Edited Photos", "Delivery Days"][i]; return fail(() => whole(v[col], col, d.min, d.max)); });
    const flags = [["Travel/Stay", s?.travel], ["Location", s?.location], ["Makeup", s?.makeup], ["Costume", s?.costume]] as const;
    // Extras the service does not offer are ignored, as in the panel.
    const extras = flags.map(([col, enabled]) => { const t = fail(() => triState(v[col], col)); return enabled ? (t ?? null) : null; });
    if (s && level) {
      const key = `${plan.p.email}/${s.id}/${level}`;
      if (seenPackages.has(key)) { errors.push({ sheet: "Packages", row, column: "Level", message: "This service and level is listed twice for this photographer." }); blocked.add(plan.p.email); continue; }
      seenPackages.add(key);
    }
    if (s && level && base != null && offer != null && inclusions && reels != null && photos != null && days != null) {
      plan.packages.push({ row, serviceId: s.id, level, basePrice: base.toFixed(2), offerPrice: offer.toFixed(2), inclusions, shortDescription: short ?? null, detailedDescription: detailed ?? null, youtubeUrl: yt ?? null, extras, reelsCount: reels, editedPhotosCount: photos, deliveryDays: days });
    }
  }

  // Every photographer needs at least one valid package (the setup form's first package is mandatory too).
  for (const plan of plans.values()) {
    if (!blocked.has(plan.p.email) && !plan.packages.length) {
      errors.push({ sheet: "Photographers", row: plan.p.row, column: "Email", message: "No valid package for this photographer. Add at least one row on the Packages sheet." });
      blocked.add(plan.p.email);
    }
  }
  // Every Photographers row with its outcome, so the admin sees valid, duplicate and error rows side by side.
  const packageEmailByRow = new Map(kRows.map((r) => [r.row, email(r.v.Email)]));
  const rows: PreviewRow[] = pRows.map(({ row, v }) => {
    const mail = email(v.Email);
    const name = v["Business Name"];
    if (mail && ref.existing.has(mail)) return { row, email: mail, name, status: "exists", messages: ["Already exists. Skipped; nothing is changed."] };
    const messages = errors
      .filter((e) => (e.sheet === "Photographers" && e.row === row) || (e.sheet === "Packages" && !!mail && packageEmailByRow.get(e.row) === mail))
      .map((e) => `${e.sheet} row ${e.row}, ${e.column}: ${e.message}`);
    const ok = !!mail && plans.get(mail)?.p.row === row && !blocked.has(mail);
    if (!ok && !messages.length) messages.push("Skipped because of an error on another row of this photographer.");
    return { row, email: v.Email || "(no email)", name, status: ok ? "valid" : "error", messages };
  });
  const shownRows = new Set(pRows.map((r) => r.row));
  const packageRowsShown = new Set(rows.flatMap((r) => (r.status === "error" ? errors.filter((e) => e.sheet === "Packages" && packageEmailByRow.get(e.row) === email(r.email)).map((e) => e.row) : [])));
  const other = errors.filter((e) => !(e.sheet === "Photographers" && shownRows.has(e.row)) && !(e.sheet === "Packages" && packageRowsShown.has(e.row)));
  const count = (status: PreviewRow["status"]) => rows.filter((r) => r.status === status).length;
  const byRow = (a: ImportError, b: ImportError) => a.sheet.localeCompare(b.sheet) || a.row - b.row;

  // Check only: report what would happen, write nothing.
  if (opts.dryRun) return { imported: 0, skipped: count("exists"), failed: count("error"), deferred: 0, awaiting: count("valid"), held: false, preview: true, rows, other, errors: errors.sort(byRow) };
  // Errors: nothing is written until the admin chooses to leave the photographers with errors out (skipInvalid).
  if (errors.length && !opts.skipInvalid) return { imported: 0, skipped: count("exists"), failed: count("error"), deferred: 0, awaiting: count("valid"), held: true, preview: false, rows, other, errors: errors.sort(byRow) };

  // Import: one transaction per valid photographer. The password only satisfies admin_create_photographer; it is
  // random, never stored or logged, and nobody receives it.
  let imported = 0;
  let deferred = 0;
  const started = Date.now();
  for (const { p, serviceIds, modelIds, packages: pkgs } of plans.values()) {
    if (blocked.has(p.email)) continue;
    if (Date.now() - started > (opts.budgetMs ?? MAX_IMPORT_MS)) {
      deferred++;
      const waiting = rows.find((r) => r.row === p.row);
      if (waiting) { waiting.status = "waiting"; waiting.messages = ["Not processed: time limit reached. Upload the same file again."]; }
      continue;
    }
    try {
      await withUser(adminId, async (tx: Tx) => {
        const [created] = await tx.execute<{ id: string }>(sql`select public.admin_create_photographer(${p.email}, ${randomBytes(24).toString("base64url")}, ${p.name}) as id`);
        const id = created.id;
        await tx.update(photographers).set({ isDraft: true, phone: p.phone, whatsapp: p.whatsapp, stateId: p.stateId, cityId: p.cityId, areaId: p.areaId, about: p.about, instagramUrl: p.instagramUrl, youtubeUrl: p.youtubeUrl, websiteUrl: p.websiteUrl }).where(eq(photographers.id, id));
        if (modelIds.length) await tx.insert(photographerPhones).values(modelIds.map((modelId) => ({ photographerId: id, modelId })));
        if (serviceIds.length) await tx.insert(photographerServices).values(serviceIds.map((serviceId) => ({ photographerId: id, serviceId })));
        if (pkgs.length) {
          await tx.insert(packages).values(pkgs.map((k) => ({
            photographerId: id, serviceId: k.serviceId, level: k.level, name: LEVEL_LABEL[k.level], status: "draft" as const,
            basePrice: k.basePrice, offerPrice: k.offerPrice, price: k.offerPrice, inclusions: k.inclusions,
            shortDescription: k.shortDescription, detailedDescription: k.detailedDescription, youtubeUrl: k.youtubeUrl,
            travelStayIncluded: k.extras[0], locationIncluded: k.extras[1], makeupIncluded: k.extras[2], costumeIncluded: k.extras[3],
            reelsCount: k.reelsCount, editedPhotosCount: k.editedPhotosCount, deliveryDays: k.deliveryDays,
          })));
        }
      });
      imported++;
      const done = rows.find((r) => r.row === p.row);
      if (done) { done.status = "imported"; done.messages = ["Imported as a draft."]; }
    } catch (e) {
      const lost = rows.find((r) => r.row === p.row);
      if (lost) { lost.status = "error"; lost.messages = [`Not imported: ${dbMessage(e)}`]; }
      errors.push({ sheet: "Photographers", row: p.row, column: "—", message: `Not imported: ${dbMessage(e)}` });
    }
  }
  return { imported, skipped: count("exists"), failed: count("error"), deferred, awaiting: 0, held: false, preview: false, rows, other, errors: errors.sort(byRow) };
}

// ---------- publish a draft ----------

export class PublishBlocked extends Error {}

/**
 * Publishes one imported draft inside the caller's admin transaction: approves the photographer (existing
 * approvePhotographer: also publishes its pending_review packages that have a banner image) and publishes its draft
 * packages that have one. Packages without a banner stay draft. approvePhotographer refuses (with the list of what is
 * missing) until the profile is complete and a package has a banner, so nobody goes live without an offer. The photographer then leaves the Drafts page and shows on the Photographers page.
 */
export async function publishDraftTx(tx: Tx, id: string): Promise<string> {
  const [draft] = await tx.select({ id: photographers.id }).from(photographers)
    .where(and(eq(photographers.id, id), eq(photographers.isDraft, true), eq(photographers.status, "pending"))).for("update");
  if (!draft) throw new PublishBlocked("This draft was already published or no longer exists.");
  const hasBanner = sql`exists (select 1 from ${packageImages} where ${packageImages.packageId} = ${packages.id})`;
  await approvePhotographer(tx, id); // refuses (ApprovalBlocked) while the profile is incomplete or no package has a banner
  await tx.update(packages).set({ status: "published" })
    .where(and(eq(packages.photographerId, id), eq(packages.status, "draft"), hasBanner));
  await tx.update(photographers).set({ isDraft: false }).where(eq(photographers.id, id));
  const [live] = await tx.select({ n: count() }).from(packages).where(and(eq(packages.photographerId, id), eq(packages.status, "published")));
  const [left] = await tx.select({ n: count() }).from(packages).where(and(eq(packages.photographerId, id), eq(packages.status, "draft")));
  return `Published. ${live.n} package${live.n === 1 ? "" : "s"} live${left.n ? `, ${left.n} still draft (no banner image)` : ""}.`;
}

// ---------- template ----------

/** Emails of the two sample photographers in the downloadable sample workbook. */
export const SAMPLE_EMAILS = ["sample.one@example.com", "sample.two@example.com"] as const;

export async function buildTemplate(adminId: string): Promise<Buffer> {
  const ref = await withUser(adminId, async (tx) => ({
    cities: await tx.select({ state: states.name, city: cities.name }).from(cities).innerJoin(states, eq(states.id, cities.stateId)).orderBy(states.name, cities.name),
    services: await tx.select({ name: services.name }).from(services).where(eq(services.status, "active")).orderBy(services.name),
    models: await tx.select({ brand: smartphoneBrands.name, name: smartphoneModels.name }).from(smartphoneModels)
      .innerJoin(smartphoneBrands, eq(smartphoneBrands.id, smartphoneModels.brandId))
      .where(and(eq(smartphoneModels.status, "active"), eq(smartphoneBrands.status, "active"))).orderBy(smartphoneBrands.name, smartphoneModels.name),
  }));
  const wb = new ExcelJS.Workbook();
  // Example rows use a real state, city and services from the database, so the sample uploads without errors.
  const loc = ref.cities[0];
  const [svc1, svc2] = ref.services.map((x) => x.name);
  const [ph1, ph2] = ref.models.map((m) => `${m.brand} ${m.name}`);
  const examples = !loc || !svc1 ? null : {
    photographers: [
      { Email: SAMPLE_EMAILS[0], "Business Name": "Sample Studio One", Phone: "9876500001", WhatsApp: "9876500001", State: loc.state, City: loc.city, Services: [svc1, svc2].filter(Boolean).join(", "), Smartphones: [ph1, ph2].filter(Boolean).join(", "), About: "Wedding and portrait photography shot on a smartphone.", "Instagram URL": "https://www.instagram.com/samplestudioone", "YouTube URL": "https://www.youtube.com/watch?v=dQw4w9WgXcQ", "Website URL": "https://www.example.com" },
      { Email: SAMPLE_EMAILS[1], "Business Name": "Sample Studio Two", Phone: "9876500002", WhatsApp: "9876500002", State: loc.state, City: loc.city, Services: svc1, Smartphones: ph1, About: "Portrait and event photography.", "Instagram URL": "https://www.instagram.com/samplestudiotwo" },
    ],
    packages: [
      { Email: SAMPLE_EMAILS[0], Service: svc1, Level: "basic", "Base Price": 4999, "Offer Price": 3999, Inclusions: "2 hours shoot\n20 edited photos", "Short Description": "Quick shoot", "Travel/Stay": "no", Reels: 0, "Edited Photos": 20, "Delivery Days": 5 },
      { Email: SAMPLE_EMAILS[0], Service: svc1, Level: "standard", "Base Price": 8999, "Offer Price": 6999, Inclusions: "4 hours shoot; 50 edited photos; 1 reel", "Detailed Description": "Longer shoot with a short reel.", "YouTube URL": "https://youtu.be/dQw4w9WgXcQ", "Travel/Stay": "yes", Location: "yes", Reels: 1, "Edited Photos": 50, "Delivery Days": 7 },
      ...(svc2 ? [{ Email: SAMPLE_EMAILS[0], Service: svc2, Level: "basic", "Base Price": 5999, "Offer Price": 4499, Inclusions: "3 hours shoot; 30 edited photos", Reels: 0, "Edited Photos": 30, "Delivery Days": 5 }] : []),
      { Email: SAMPLE_EMAILS[1], Service: svc1, Level: "basic", "Base Price": 3999, "Offer Price": 2999, Inclusions: "1 hour shoot; 15 edited photos", Reels: 0, "Edited Photos": 15, "Delivery Days": 3 },
    ],
  };
  const sheet = (name: string, headers: readonly string[], rows: readonly Partial<Record<string, string | number>>[] = []) => {
    const ws = wb.addWorksheet(name);
    const head = ws.addRow([...headers]);
    head.font = { bold: true };
    const required: readonly string[] = REQUIRED[name as keyof typeof REQUIRED] ?? [];
    head.eachCell((c) => { if (required.includes(String(c.value))) c.fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FFFDE68A" } }; }); // yellow = required
    for (const r of rows) ws.addRow(headers.map((h) => r[h] ?? "")).alignment = { wrapText: true, vertical: "top" };
    ws.columns = headers.map((h) => ({ width: Math.max(16, h.length + 4) }));
    ws.views = [{ state: "frozen", ySplit: 1 }];
    return ws;
  };
  const notes = wb.addWorksheet("Instructions");
  [
    "Rows 2 onward on each sheet are SAMPLES (emails sample.one / sample.two @example.com). Replace them with your data, or delete them, before uploading.",
    "Fill the Photographers and Packages sheets. Keep the header row unchanged. Rows are linked by Email. Yellow headers are required.",
    "Smartphones: same rule, in ONE cell separated by commas, written as Brand Model exactly as on the Lists sheet, e.g. Apple iPhone 15, Samsung Galaxy S24.",
    "Every photographer needs at least one valid service, at least one smartphone and at least one package. A photographer missing any required field is reported by row and column; you can then skip those photographers and import the rest. Profile photo and banner images are added in the Admin panel afterwards.",
    "Services: write all of a photographer's services in ONE cell on the Photographers sheet, separated by commas. One comma = one service, e.g. Wedding, Portrait, Event.",
    `Required: Photographers = ${REQUIRED.Photographers.join(", ")}. Packages = ${REQUIRED.Packages.join(", ")}.`,
    `State, City and Service must match the Lists sheet. Level: basic, standard or premium. Prices are at least ₹${MIN_PRICE}; Offer Price must be below Base Price.`,
    "A package's Service must be one of that photographer's services (their Services cell). Inclusions: one item per line or separated by ;.",
    "Travel/Stay, Location, Makeup and Costume: yes, no or blank. Reels (0-9999), Edited Photos (1-9999) and Delivery Days (1-365): whole numbers, required.",
    `Up to ${MAX_IMPORT_PHOTOGRAPHERS} photographers per file. Photographers whose email already exists are skipped, never changed.`,
    "Imported photographers stay pending and packages stay draft. Add images and smartphones, then approve and publish in the Admin panel.",
  ].forEach((l) => notes.addRow([l]));
  notes.getColumn(1).width = 140;
  sheet("Photographers", PHOTOGRAPHER_HEADERS, examples?.photographers);
  const pk = sheet("Packages", PACKAGE_HEADERS, examples?.packages);
  const list = (col: string, values: string[]) => { for (let r = 2; r <= 501; r++) pk.getCell(`${col}${r}`).dataValidation = { type: "list", allowBlank: true, formulae: [`"${values.join(",")}"`] }; };
  list("C", [...LEVELS]);
  ["J", "K", "L", "M"].forEach((c) => list(c, ["yes", "no"]));
  const lists = wb.addWorksheet("Lists");
  lists.addRow(["State", "City", "", "Service", "", "Smartphone (Brand Model)"]).font = { bold: true };
  const rows = Math.max(ref.cities.length, ref.services.length, ref.models.length);
  for (let i = 0; i < rows; i++) lists.addRow([ref.cities[i]?.state, ref.cities[i]?.city, "", ref.services[i]?.name, "", ref.models[i] && `${ref.models[i].brand} ${ref.models[i].name}`]);
  lists.columns = [{ width: 24 }, { width: 24 }, { width: 4 }, { width: 28 }, { width: 4 }, { width: 34 }];
  return Buffer.from(await wb.xlsx.writeBuffer());
}
