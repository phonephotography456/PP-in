import Link from "next/link";
import { LevelIcon } from "./LevelIcon";
import { CategoryBadge, RatingStars, VerifiedSeal } from "./VerifiedRating";
import { Photo } from "./Photo";
import { Price } from "./Price";
import { ContactButton, type Lead } from "./ContactGate";
import { LEVEL_LABEL, serviceHref, telHref, whatsappHref } from "@/lib/format";
import type { PackageCardData, PackageExtras as PackageExtrasData, PackageFacts as PackageFactsData } from "@/lib/public";

// Global rule: every package card (stretched link) opens the photographer's page for that service.
// The Call button sits above the link; View Details opens the same page.
export function PackageCard({ pkg }: { pkg: PackageCardData }) {
  const p = pkg.photographer;
  const tel = telHref(p.phone);
  const wa = whatsappHref(p.whatsapp, `Hi ${p.name}, I'm interested in your ${pkg.serviceName} ${LEVEL_LABEL[pkg.level]} package. I found you on PhonePhotography.in.`);
  const details = serviceHref(p.slug, pkg.serviceSlug);
  return (
    <div className="group relative flex flex-col overflow-hidden rounded-2xl border border-line bg-canvas transition hover:border-ink shadow-[0_2px_12px_rgba(0,0,0,0.06)] hover:shadow-[0_4px_16px_rgba(0,0,0,0.09)]">
      <div className="relative">
        <Photo src={pkg.image} alt={`${pkg.serviceName} by ${p.name}`} className="aspect-[16/9]" />
        <span className="absolute left-3 top-3 flex items-center gap-1.5 rounded-sm bg-canvas px-2.5 py-1 text-xs font-bold"><LevelIcon level={pkg.level} size={16} />{LEVEL_LABEL[pkg.level]}</span>
        {pkg.sponsored && <span className="absolute bottom-3 right-3 rounded-sm bg-ink px-2 py-1 text-xs font-bold text-on-brand">Sponsored</span>}
        <CategoryBadge category={p.category} className="absolute right-3 top-3" />
      </div>
      <div className="flex flex-1 flex-col px-5 pb-5">
        <Photo src={p.logo} alt={`${p.name} logo`} className="-mt-9 h-[72px] w-[72px] rounded-full border-4 border-canvas" sizes="72px" />
        <h3 className="mt-3 text-lg font-bold leading-snug">
          <Link href={details} className="after:absolute after:inset-0">{p.name}</Link>
          <span className="ml-1.5 inline-block align-[-3px]"><VerifiedSeal size={18} /></span>
        </h3>
        <ul className="mt-2 flex flex-wrap gap-2">
          {pkg.rating ? (
            <li className="flex items-center gap-1.5 text-sm">
              <span className="font-semibold">{pkg.rating.average.toFixed(1)}</span>
              <RatingStars rating={pkg.rating.average} />
              <span className="text-muted">({pkg.rating.count})</span>
            </li>
          ) : (
            <li className="badge-accent">{pkg.serviceName}</li>
          )}
          {p.phoneModel && <li className="badge">{p.phoneModel}</li>}
        </ul>
        <div className="mt-3"><Price base={pkg.basePrice} offer={pkg.offerPrice} /></div>
        <Location area={p.area} city={p.city} state={p.state} />
        <PackageFacts facts={pkg.facts} />
        <PackageExtras extras={pkg.extras} />
        <div className="relative z-10 mt-auto grid grid-cols-2 gap-3 pt-4">
          {tel || wa ? <ContactButton tel={tel} wa={wa} label="Call Now" className="btn-primary" lead={{ slug: p.slug, packageId: pkg.id }} /> : <span />}
          <Link href={details} className="btn-outline">View Details</Link>
        </div>
      </div>
    </div>
  );
}

export function Location({ area = null, city, state }: { area?: string | null; city: string | null; state: string | null }) {
  if (!area && !city && !state) return null;
  return (
    <p className="mt-3 flex items-center gap-1.5 text-sm text-muted">
      <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden><path d="M12 21s7-6.2 7-11a7 7 0 1 0-14 0c0 4.8 7 11 7 11Z" /><circle cx="12" cy="10" r="2.5" /></svg>
      {[area, city, state].filter(Boolean).join(", ")}
    </p>
  );
}

/** Reels, edited photos and delivery time. Values missing on older packages are not shown. */
export function PackageFacts({ facts }: { facts: PackageFactsData }) {
  const rows: [string, string][] = [];
  if (facts.reels !== null) rows.push(["Reels", String(facts.reels)]);
  if (facts.editedPhotos !== null) rows.push(["Edited photos", String(facts.editedPhotos)]);
  if (facts.deliveryDays !== null) rows.push(["Delivery", `${facts.deliveryDays} ${facts.deliveryDays === 1 ? "day" : "days"}`]);
  if (!rows.length) return null;
  // Three equal cells: bold value on top, small label under it (dt stays first in the DOM, so it reads "Reels: 0").
  return (
    <dl className="@container mt-4 flex divide-x divide-line rounded-md border border-line text-center">
      {rows.map(([label, value]) => (
        <div key={label} className="flex min-w-fit flex-auto flex-col-reverse items-center justify-end px-2.5 py-2.5">
          <dt className="mt-0.5 whitespace-nowrap text-[clamp(0.65rem,3.4cqw,0.75rem)] text-muted">{label}</dt>
          <dd className="whitespace-nowrap text-[clamp(0.85rem,5cqw,1rem)] font-bold leading-tight">{value}</dd>
        </div>
      ))}
    </dl>
  );
}

// Lucide-style 24px outline icons, one per extra.
const EXTRAS = [
  { key: "travelStay", label: "Travel & Stay", icon: <><path d="M3 11l9-7 9 7" /><path d="M5 10v10h14V10" /><path d="M10 20v-6h4v6" /></> },
  { key: "location", label: "Location", icon: <><path d="M12 21s7-6.2 7-11a7 7 0 1 0-14 0c0 4.8 7 11 7 11Z" /><circle cx="12" cy="10" r="2.5" /></> },
  { key: "makeup", label: "Makeup", icon: <><path d="M12 3l1.8 5.2L19 10l-5.2 1.8L12 17l-1.8-5.2L5 10l5.2-1.8L12 3Z" /><path d="M19 17v4M17 19h4" /></> },
  { key: "costume", label: "Costume", icon: <path d="M8 3 3 6l2 4 3-1v12h8V9l3 1 2-4-5-3a4 4 0 0 1-8 0Z" /> },
] as const;

/** Boxes with icon on top, then the title, then a green tick (included) or red cross (not included). Items left blank are not shown. */
export function PackageExtras({ extras }: { extras: PackageExtrasData }) {
  const shown = EXTRAS.filter((e) => extras[e.key] !== null);
  if (!shown.length) return null;
  return (
    <ul className="mt-5 grid grid-flow-col auto-cols-fr gap-2">
      {shown.map((e) => {
        const on = extras[e.key] === true;
        return (
          <li key={e.key} className="flex min-w-0 flex-col items-center gap-0.5 rounded-md border border-line px-1 py-1.5 text-center">
            <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" className="text-muted" strokeLinecap="round" strokeLinejoin="round" aria-hidden>{e.icon}</svg>
            <span className="text-[10px] font-medium leading-tight">{e.label}</span>
            <svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round"
              className={on ? "text-success" : "text-danger"} aria-label={on ? "Included" : "Not included"} role="img">
              {on ? <path d="m5 12 5 5 9-10" /> : <path d="M6 6l12 12M18 6 6 18" />}
            </svg>
          </li>
        );
      })}
    </ul>
  );
}

/** Call / WhatsApp buttons; each renders only when the photographer has that contact. Both open the contact notice first. */
export function Contact({ tel, wa, lead }: { tel: string | null; wa: string | null; lead: Lead }) {
  if (!tel && !wa) return null;
  return (
    <div className="relative z-10 mt-auto grid grid-cols-2 gap-3 pt-4">
      {tel ? <ContactButton tel={tel} wa={wa} label="Call Now" className="btn-primary" lead={lead} /> : <span />}
      {wa ? <ContactButton tel={tel} wa={wa} label="WhatsApp" className="btn-outline" lead={lead} /> : <span />}
    </div>
  );
}
