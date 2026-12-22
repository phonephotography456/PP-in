import type { Metadata } from "next";
import { notFound } from "next/navigation";
import Link from "next/link";
import { JsonLd } from "@/components/JsonLd";
import { breadcrumbJsonLd, profileJsonLd, serviceJsonLd } from "@/lib/jsonld";
import { PortfolioGrid, ProfileHeader, profileContactLinks } from "@/components/ProfileHeader";
import { HowBookingWorks, deliveryRange } from "@/components/HowBookingWorks";
import { Impression } from "@/components/Impression";
import { StickyContact } from "@/components/ContactGate";
import { Reviews } from "@/components/Reviews";
import { TierCards } from "@/components/TierCards";
import { serviceHref } from "@/lib/format";
import { getProfile, getProfileService } from "@/lib/public";
import { TITLE_MAX, clip, pageMetadata } from "@/lib/seo";
import { SITE_NAME } from "@/lib/site";

export async function profileMetadata(slug: string): Promise<Metadata> {
  const p = await getProfile(slug);
  if (!p) return { title: "Page not found", robots: { index: false } };
  const place = [p.city, p.state].filter(Boolean).join(", ");
  const title = `${p.name} – Smartphone Photographer${p.city || p.state ? ` in ${p.city ?? p.state}` : ""}`;
  const offers = p.services.map((s) => s.name).join(", ");
  return pageMetadata({
    path: `/phone-photographers/p/${p.slug}`,
    title,
    // Name + location first; the brand suffix is added only while the whole title fits in a search result.
    absoluteTitle: title.length + ` | ${SITE_NAME}`.length > TITLE_MAX,
    description: p.about
      ? clip(p.about)
      : `${p.name} is a smartphone photographer${place ? ` in ${place}` : ""}${offers ? ` offering ${offers}` : ""}. View packages and contact them directly.`,
    index: p.services.length > 0, // a profile with no published package has nothing to offer a searcher yet
    // Generated share card (app/og/p/[slug]): banner, profile photo, name, place; a small JPEG so WhatsApp shows it large.
    image: { url: `/og/p/${p.slug}`, width: 1200, height: 630, alt: `${p.name}, smartphone photographer` },
    type: "profile",
  });
}

/**
 * One page per photographer, shown for one service (the first unless `service` names another; the others are tabs).
 * `service` comes from a route param, never from request data, so the whole page is prerendered and cached. The public
 * URL stays `?service=`: proxy.ts rewrites it to the internal /phone-photographers/p/<slug>/<service> route.
 */
export async function ProfileView({ slug, service }: { slug: string; service?: string }) {
  const p = await getProfile(slug);
  if (!p) notFound();
  const current = p.services.find((s) => s.slug === service) ?? p.services[0];
  const offer = current ? await getProfileService(p.slug, current.slug) : null;
  const contact = { slug: p.slug, name: p.name, phone: p.phone, whatsapp: p.whatsapp };
  // Location pages exist only for an active state + city (getProfile drops inactive ones).
  const statePath = p.stateSlug ? `/phone-photographers/${p.stateSlug}` : null;
  const cityPath = statePath && p.citySlug ? `${statePath}/${p.citySlug}` : null;
  const crumbs = [
    { name: "Photographers", path: "/phone-photographers" },
    ...(statePath && p.state ? [{ name: p.state, path: statePath }] : []),
    ...(cityPath && p.city ? [{ name: p.city, path: cityPath }] : []),
    { name: p.name, path: `/phone-photographers/p/${p.slug}` },
  ];

  return (
    <article>
      <Impression slug={p.slug} kind="profile" />
      <nav aria-label="Breadcrumb" className="container-page py-3 text-sm text-muted">
        {crumbs.slice(0, -1).map((c) => <span key={c.path}><Link href={c.path} className="hover:underline">{c.name}</Link> / </span>)}
        {p.name}
      </nav>
      <ProfileHeader p={p} intro={p.about} subtitle={current?.name} />
      <div className="container-page">
        {/* One JSON-LD block for the page (profile + selected service + breadcrumb). */}
        <JsonLd data={{ "@graph": [profileJsonLd(p, offer?.reviews), ...(offer ? [serviceJsonLd(p, offer)] : []), breadcrumbJsonLd(crumbs)] }} />
        {p.services.length > 1 && (
          <nav aria-label="Services" className="mt-8 flex flex-wrap items-center gap-2">
            <span className="text-sm font-semibold">Other services</span>
            {p.services.map((x) => {
              const active = x.slug === current?.slug;
              return (
                <Link key={x.slug} href={serviceHref(p.slug, x.slug)} scroll={false} aria-current={active ? "true" : undefined}
                  className={`rounded-md border px-4 py-2 text-sm font-semibold ${active ? "border-ink bg-ink text-on-brand" : "border-line hover:border-ink"}`}>{x.name}</Link>
              );
            })}
          </nav>
        )}
        {offer ? (
          <section className="mt-8">
            <h2 className="heading-section">{offer.service.name} packages</h2>
            <div className="mt-5"><TierCards pkgs={offer.packages} serviceName={offer.service.name} contact={contact} /></div>
          </section>
        ) : (
          <p className="mt-10 text-sm text-muted">No packages published yet.</p>
        )}
        {offer && <HowBookingWorks delivery={deliveryRange(offer.packages.map((k) => k.facts.deliveryDays))} className="mt-10" />}
        {offer && <PortfolioGrid videos={offer.videos} images={offer.portfolio} title={`${offer.service.name} portfolio`} empty={`No ${offer.service.name.toLowerCase()} portfolio images yet.`} />}
        {offer && <div className="pb-4"><Reviews photographerId={p.id} serviceId={offer.service.id} targets={offer.reviewTargets} path={serviceHref(p.slug, offer.service.slug)} reviews={offer.reviews} /></div>}
        {cityPath && (
          <nav aria-labelledby="more-title" className="mt-12 border-t border-line pt-8">
            <h2 id="more-title" className="text-base font-bold">More photographers in {p.city}</h2>
            <ul className="mt-3 flex flex-wrap gap-2 text-sm">
              {p.services.map((x) => <li key={x.slug}><Link href={`${cityPath}/${x.slug}`} className="rounded-md border border-line px-3 py-1.5 font-medium hover:border-ink">{x.name} photographers in {p.city}</Link></li>)}
              <li><Link href={cityPath} className="rounded-md border border-line px-3 py-1.5 font-medium hover:border-ink">All photographers in {p.city}</Link></li>
            </ul>
          </nav>
        )}
      </div>
      <StickyContact {...profileContactLinks(p)} lead={{ slug: p.slug }} />
    </article>
  );
}
