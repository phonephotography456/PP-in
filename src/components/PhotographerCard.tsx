import Link from "next/link";
import { Impression } from "./Impression";
import { Contact, Location } from "./PackageCard";
import { Photo } from "./Photo";
import { CategoryBadge, RatingStars, VerifiedSeal } from "./VerifiedRating";
import { inr, serviceHref, telHref, whatsappHref } from "@/lib/format";
import type { PhotographerCardData } from "@/lib/public";

const MAX_SERVICES = 2;

/** Describes the cover for search and screen readers: who, which services, where. */
const coverAlt = (p: PhotographerCardData) =>
  [p.name, p.services.slice(0, MAX_SERVICES).join(" and ").toLowerCase(), "phone photography", p.city && `in ${p.city}`].filter(Boolean).join(" ");

// `service` (slug): the service the visitor filtered by, opened first on the profile.
// Cover + overlapping logo, service chips, location, Call / WhatsApp. Whole card links to the profile.
// `priority`: first card of a listing (usually the largest image above the fold) loads eagerly at high priority.
export function PhotographerCard({ p, service, viewServices = false, priority = false }: { p: PhotographerCardData; service?: string; viewServices?: boolean; priority?: boolean }) {
  const href = service ? serviceHref(p.slug, service) : `/phone-photographers/p/${p.slug}`;
  return (
    <div className="group relative flex flex-col overflow-hidden rounded-2xl border border-line bg-canvas transition hover:border-ink shadow-[0_2px_12px_rgba(0,0,0,0.06)] hover:shadow-[0_4px_16px_rgba(0,0,0,0.09)]">
      <Impression slug={p.slug} kind="listing" />
      <div className="relative">
        <Photo src={p.cover} alt={coverAlt(p)} className="aspect-[16/9]" priority={priority} />
        <CategoryBadge category={p.category} className="absolute right-3 top-3" />
      </div>
      <div className="flex flex-1 flex-col px-5 pb-5">
        <Photo src={p.logo} alt={`${p.name} logo`} className="-mt-9 h-[72px] w-[72px] rounded-full border-4 border-canvas" sizes="72px" />
        <h3 className="mt-3 text-lg font-bold leading-snug">
          <Link href={href} className="after:absolute after:inset-0">{p.name}</Link>
          <span className="ml-1.5 inline-block align-[-3px]"><VerifiedSeal size={18} /></span>
        </h3>
        {p.phoneModel && <p className="text-sm text-muted">Shot on {p.phoneModel}</p>}
        {p.rating && (
          <p className="mt-2 flex items-center gap-1.5 text-sm">
            <span className="font-semibold">{p.rating.average.toFixed(1)}</span>
            <RatingStars rating={p.rating.average} />
            <span className="text-muted">({p.rating.count})</span>
          </p>
        )}
        {p.priceFrom !== null && p.priceTo !== null && (
          <p className="mt-2 font-bold">{p.priceFrom === p.priceTo ? inr(p.priceFrom) : `${inr(p.priceFrom)} – ${inr(p.priceTo)}`}</p>
        )}
        {p.services.length > 0 && (
          <ul className="mt-3 flex flex-wrap gap-2">
            {p.services.slice(0, MAX_SERVICES).map((s) => <li key={s} className="badge">{s}</li>)}
            {p.services.length > MAX_SERVICES && <li className="badge">+{p.services.length - MAX_SERVICES}</li>}
          </ul>
        )}
        {/* mt-auto pins location + action to the card bottom so cards in a row line up */}
        <div className="mt-auto">
          <Location area={p.area} city={p.city} state={p.state} />
          {viewServices
            ? <Link href={href} className="btn-primary relative mt-4 w-full">View services</Link>
            : <Contact tel={telHref(p.phone)} wa={whatsappHref(p.whatsapp, `Hi ${p.name}, I found you on PhonePhotography.in.`)} lead={{ slug: p.slug }} />}
        </div>
      </div>
    </div>
  );
}
