import { getFactSheet } from "@/lib/public";
import { LEVEL_LABEL, inr } from "@/lib/format";
import { andList, plural } from "@/lib/seo";

/**
 * "Quick facts" card of a service page: plain HTML table of live numbers (price range, package levels, phone models,
 * photographer count) read from the same data as the listings, so crawlers and AI answers get current facts in the
 * first HTML. Renders nothing when nothing is published.
 */
export async function QuickFacts({ service, place, filters }: { service?: string; place?: string; filters: { state?: string; city?: string; service?: string } }) {
  const f = await getFactSheet(filters);
  if (!f.photographers || f.from === null || f.to === null) return null;

  const span = (r: [number, number], unit: (n: number) => string) => (r[0] === r[1] ? unit(r[0]) : `${r[0]} – ${unit(r[1])}`);
  const rows: [string, string][] = [
    ...(service ? [["Service", `${service} phone photography`] as [string, string]] : []),
    ["Location", place ?? "India"],
    ["Price range", f.from === f.to ? inr(f.from) : `${inr(f.from)} – ${inr(f.to)}`],
    ["Packages", andList(f.levels.map((l) => LEVEL_LABEL[l]))],
    ...(f.reels ? [["Reels", span(f.reels, (n) => plural(n, "reel"))] as [string, string]] : []),
    ...(f.editedPhotos ? [["Edited photos", span(f.editedPhotos, (n) => plural(n, "edited photo"))] as [string, string]] : []),
    ...(f.deliveryDays ? [["Delivery time", span(f.deliveryDays, (n) => plural(n, "day"))] as [string, string]] : []),
    ["Photographers listed", String(f.photographers)],
    ...(f.models.length ? [["Smartphones used", andList(f.models)] as [string, string]] : []),
    ["Booking", "Direct call / WhatsApp with the photographer"],
  ];

  return (
    <section aria-labelledby="quick-facts" className="rounded-2xl border border-line bg-canvas p-6 shadow-sm sm:p-7">
      <h2 id="quick-facts" className="text-2xl font-extrabold tracking-tight">{service ?? place ?? "India"} – Quick Facts</h2>
      <p className="mt-1 text-sm text-muted">{plural(f.photographers, "photographer")} listed{place ? ` in ${place}` : ""}. Live from the listings.</p>
      <dl className="mt-3 grid gap-x-10 group-data-wide:sm:grid-cols-2">
        {rows.map(([k, v]) => (
          <div key={k} className="border-t border-line py-3 first:border-t-0">
            <dt className="text-sm text-muted">{k}</dt>
            <dd className={`mt-0.5 font-semibold ${k === "Price range" ? "text-brand" : ""}`}>{v}</dd>
          </div>
        ))}
      </dl>
    </section>
  );
}
