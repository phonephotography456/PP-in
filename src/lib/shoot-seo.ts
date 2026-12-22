/**
 * Default title, meta description and H1 of the location and service pages. Admin text always wins over these.
 * The description is also the intro under the H1, and states only what the live listings show: no fixed prices or
 * delivery times (getCoverage: approved photographers with a published package).
 */
import { inr } from "./format";
import { andList, plural } from "./seo";

const TITLE_MAX = 60;

type Facts = { photographers: number; from: number | null; places: { cityName: string }[]; services: { name: string }[] };

export function shootSeo({ service, place, inCity = false, page = 1, facts }: { service?: string; place?: string; inCity?: boolean; page?: number; facts: Facts }) {
  // "Product Photography" must not read "Product Photography Phone Photography".
  const name = service?.replace(/\b(photography|photographers?|reels?)\b/gi, "").replace(/\s+/g, " ").replace(/^[\s&+/,-]+|[\s&+/,-]+$/g, "") ?? "";
  const where = place ?? "India";
  const suffix = page > 1 ? ` – Page ${page}` : ""; // same as withPage() in lib/seo, which appends it
  // "Reels Shoot" leaves only "Shoot": name the service whole instead of "… for Shoot in …".
  const whole = /^shoots?$/i.test(name) ? `${service} by Phone Photographers in ${where}` : null;
  const long = whole ?? `${name ? `${name} ` : ""}Phone Photography & Reels in ${where}`;
  const short = whole ?? `${name ? `${name} ` : ""}Phone Photography in ${where}`;

  // Prefer the long form with a search hook, then without it; the shortest form is the last resort.
  const titles = [`${long} – Prices & Packages`, `${short} – Prices & Packages`, long, short];

  const { photographers: n, from, places, services } = facts;
  // Cities are named only where they add something: the national page, and a state covered by more than one.
  const cities = !inCity && places.length > (place ? 1 : 0) ? andList(places.map((p) => p.cityName)) : "";
  const whereText = !cities ? where : place ? `${place} across ${cities}` : cities;
  const what = service
    ? ` ${n === 1 ? "offers" : "offer"} ${service.toLowerCase()} packages`
    : services.length ? ` ${n === 1 ? "lists" : "list"} packages for ${andList(services.slice(0, 3).map((s) => s.name.toLowerCase()))}` : "";
  const description = n
    ? `${plural(n, "smartphone photographer")} in ${whereText}${what}${from ? `, starting from ${inr(from)}` : ""}. Compare prices, then call or WhatsApp directly.`
    : `No ${service ? `${service.toLowerCase()} ` : ""}packages are published in ${where} yet.`;

  return {
    title: titles.find((t) => t.length + suffix.length <= TITLE_MAX) ?? short,
    description,
    h1: whole ?? `Phone Photography & Reels ${name ? `for ${name} ` : ""}in ${where}`,
  };
}
