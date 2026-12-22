import { plural } from "@/lib/seo";

/** [min, max] days, as the fact sheet and package facts give them. */
export type DeliveryRange = [number, number] | null;

/** Range of the delivery days of some packages (null values skipped), or null when none states a delivery time. */
export const deliveryRange = (days: (number | null | undefined)[]): DeliveryRange => {
  const d = days.filter((x): x is number => typeof x === "number");
  return d.length ? [Math.min(...d), Math.max(...d)] : null;
};

const ICONS = [
  // Compare: magnifier over a list
  <g key="compare"><circle cx="11" cy="11" r="6" /><path d="m20 20-4.2-4.2" /></g>,
  // Message: speech bubble
  <path key="message" d="M21 12a8 8 0 0 1-11.7 7L4 20l1.1-4.5A8 8 0 1 1 21 12Z" />,
  // Shoot: camera
  <g key="shoot"><path d="M4 8h3l1.5-2h7L17 8h3v11H4V8Z" /><circle cx="12" cy="13" r="3.5" /></g>,
] as const;

/**
 * "How booking works": three steps in a box, for every page where a visitor can book. The delivery time in step 3 is
 * the photographers' own (packages state it), never a fixed promise: without one the step says no time.
 */
export function HowBookingWorks({ delivery = null, className = "mt-12" }: { delivery?: DeliveryRange; className?: string }) {
  const time = delivery ? (delivery[0] === delivery[1] ? `in ${plural(delivery[0], "day")}` : `in ${delivery[0]}–${plural(delivery[1], "day")}`) : "";
  const steps = [
    { title: "Compare creators & packages", text: "Browse photographers near you, check their portfolio, reviews, price and what each package includes." },
    { title: "Message on WhatsApp", text: "Call or WhatsApp the photographer directly. Share your date and requirements, and confirm the package." },
    { title: "Shoot & get edited reels", text: `Your photographer shoots on a smartphone and delivers edited reels and photos${time ? ` ${time}` : " as stated in the package"}.` },
  ];
  return (
    <section aria-labelledby="how-booking" className={`${className} rounded-2xl border border-line bg-canvas p-6 shadow-sm sm:p-8`}>
      <h2 id="how-booking" className="text-2xl font-extrabold tracking-tight">How booking works</h2>
      <p className="mt-1 text-sm text-muted">Three simple steps. You deal directly with the photographer.</p>
      <ol className="mt-6 grid gap-6 md:grid-cols-3 md:gap-0">
        {steps.map((s, i) => (
          <li key={s.title} className={`relative flex gap-4 md:flex-col md:gap-0 ${i > 0 ? "md:border-l md:border-line md:pl-8" : ""} ${i < steps.length - 1 ? "md:pr-8" : ""}`}>
            <div className="flex shrink-0 items-center gap-3">
              <span className="grid h-12 w-12 place-items-center rounded-full bg-ink text-on-brand">
                <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden>{ICONS[i]}</svg>
              </span>
              <span className="hidden text-sm font-bold uppercase tracking-wider text-brand md:inline">Step {i + 1}</span>
            </div>
            <div className="md:mt-4">
              <h3 className="font-bold leading-snug"><span className="mr-1.5 text-brand md:hidden">{i + 1}.</span>{s.title}</h3>
              <p className="mt-1.5 text-sm leading-relaxed text-muted">{s.text}</p>
            </div>
          </li>
        ))}
      </ol>
    </section>
  );
}
