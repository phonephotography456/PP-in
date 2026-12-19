// Client-safe helpers shared by public pages and components.
export const LEVELS = ["basic", "standard", "premium"] as const;
export type Level = (typeof LEVELS)[number];
export const LEVEL_LABEL: Record<Level, string> = { basic: "Basic", standard: "Standard", premium: "Premium" };

/** Photographer categories, lowest first (DB enum photographer_category). */
export const CATEGORIES = ["new", "level_1", "level_2", "level_3", "pro"] as const;
export type Category = (typeof CATEGORIES)[number];
export const CATEGORY_LABEL: Record<Category, string> = { new: "New", level_1: "Level 1", level_2: "Level 2", level_3: "Level 3", pro: "Pro" };

// Price filters use offer_price. min inclusive, max exclusive.
/** Lowest base or offer price of any package (also a DB check, migration 0054). */
export const MIN_PRICE = 1499;

/** Mandatory facts of every package (also DB checks, migration 0063). Whole numbers within min..max. */
export const DELIVERABLES = [
  { key: "reelsCount", label: "Number of reels", min: 0, max: 9999 },
  { key: "editedPhotosCount", label: "Number of edited photos", min: 1, max: 9999 },
  { key: "deliveryDays", label: "Delivery time (days)", min: 1, max: 365 },
] as const;
/** Reads every DELIVERABLES field with `read(key)`; `fail` throws the form error (message, field name). */
export const readDeliverables = (read: (key: string) => string, fail: (message: string, field: string) => never) =>
  Object.fromEntries(DELIVERABLES.map((d) => [d.key, wholeNumber(read(d.key), d.min, d.max) ?? fail(`Enter ${d.label.toLowerCase()} as a whole number from ${d.min} to ${d.max}.`, d.key)])) as Record<(typeof DELIVERABLES)[number]["key"], number>;
/** A whole number within min..max, else null. */
export const wholeNumber = (raw: string, min: number, max: number) => {
  const n = /^\d{1,5}$/.test(raw.trim()) ? Number(raw) : NaN;
  return n >= min && n <= max ? n : null;
};

export const PRICE_RANGES = [
  { id: "0-5000", label: "Under ₹5,000", min: 0, max: 5000 },
  { id: "5000-15000", label: "₹5,000 – ₹15,000", min: 5000, max: 15000 },
  { id: "15000-30000", label: "₹15,000 – ₹30,000", min: 15000, max: 30000 },
  { id: "30000-999999999", label: "₹30,000 +", min: 30000, max: 999999999 },
];

export const inr = (n: number) => `₹${n.toLocaleString("en-IN")}`;
export const discount = (base: number, offer: number) => (base > offer ? Math.round(((base - offer) / base) * 100) : 0);

const digits = (s: string) => s.replace(/\D/g, "");
export const telHref = (phone: string | null) => (phone ? `tel:+${waNumber(phone)}` : null);
/** wa.me needs country code + digits only; bare 10-digit numbers are Indian. */
const waNumber = (s: string) => {
  const d = digits(s);
  return d.length === 10 ? `91${d}` : d;
};
export const whatsappHref = (n: string | null, text?: string) =>
  n ? `https://wa.me/${waNumber(n)}${text ? `?text=${encodeURIComponent(text)}` : ""}` : null;

/**
 * Video id from a YouTube link (watch, youtu.be, shorts, embed, live; with or without www/m), or null.
 * Only an 11-character [A-Za-z0-9_-] id is ever kept, so nothing else from the URL reaches the page.
 */
export function youtubeId(input: string | null | undefined): string | null {
  const url = URL.parse((input ?? "").trim());
  if (!url || url.protocol !== "https:") return null;
  const host = url.hostname.replace(/^(www|m)\./, "");
  let id: string | null | undefined;
  if (host === "youtu.be") id = url.pathname.split("/")[1];
  else if (host === "youtube.com") {
    const [, kind, rest] = url.pathname.split("/");
    id = kind === "watch" ? url.searchParams.get("v") : ["shorts", "embed", "live"].includes(kind) ? rest : null;
  }
  return id && /^[A-Za-z0-9_-]{11}$/.test(id) ? id : null;
}
export const youtubeWatchUrl = (id: string) => `https://www.youtube.com/watch?v=${id}`;

/** A photographer has one page; ?service= picks which of their services it shows. */
export const serviceHref = (photographerSlug: string, serviceSlug: string) => `/phone-photographers/p/${photographerSlug}?service=${serviceSlug}`;
