import Image from "next/image";
import { ContactEmail } from "./ContactEmail";
import Link from "next/link";
import { ownImage } from "./Photo";
import type { SocialLink } from "@/lib/footer";
import { CONTACT, SITE_NAME } from "@/lib/site";

const columns = (services: { slug: string; name: string }[]) => [
  {
    title: "Explore",
    links: [
      ["Home", "/"],
      ["Search", "/search"],
      ["Services", "/services"],
      ["Locations", "/locations"],
      ["Blog", "/blog"],
      ["Earn", "/earn"],
      ["Contact", "/contact-us"],
    ],
  },
  { title: "Services", links: services.map((s) => [s.name, `/services/${s.slug}`]) },
  {
    title: "Photographers",
    links: [
      ["Browse Photographers", "/phone-photographers"],
      ["Become a Photographer", "/photographer/register"],
      ["Photographer Login", "/photographer/login"],
      ["User Login", "/reviewer/login"],
    ],
  },
  {
    title: "Company",
    links: [
      ["About Us", "/about-us"],
      ["Contact Us", "/contact-us"],
      ["Privacy Policy", "/privacy-policy"],
      ["Terms & Conditions", "/terms-and-conditions"],
    ],
  },
];

export function SiteFooter({ services, logoUrl, copyright, social }: { services: { slug: string; name: string }[]; logoUrl: string | null; copyright: string; social: SocialLink[] }) {
  return (
    <footer className="mt-20 bg-ink text-on-brand">
      {/* Link columns two per row on phones, four on tablets (brand block on its own row above), five columns on laptops. */}
      <div className="container-page grid grid-cols-2 gap-x-6 gap-y-10 py-12 md:grid-cols-4 lg:grid-cols-[1.4fr_repeat(4,1fr)]">
        <div className="col-span-2 md:col-span-4 lg:col-span-1">
          <Link href="/" className="flex items-center gap-2 text-lg font-extrabold tracking-tight">
            {logoUrl ? (
              // Light backing so any logo colour stays visible on the dark footer.
              <span className="bg-canvas px-2 py-1">
                <Image src={logoUrl} alt={SITE_NAME} width={200} height={40} unoptimized={!ownImage(logoUrl)} className="h-10 w-auto max-w-[200px] object-contain" />
              </span>
            ) : (
              <>
                <span className="grid h-8 w-8 place-items-center rounded-xl bg-canvas text-sm text-ink">P</span>
                PhonePhotography
              </>
            )}
          </Link>
          <p className="mt-4 max-w-xs text-sm leading-relaxed text-on-brand/70">
            Find smartphone photographers across India, compare packages and contact them directly.
          </p>
          {(CONTACT.email || CONTACT.phone) && (
            <address className="mt-5 space-y-1 text-sm not-italic text-on-brand/70">
              {CONTACT.email && <p><ContactEmail className="hover:text-on-brand" /></p>}
              {CONTACT.phone && <p><a href={`tel:${CONTACT.phone.replace(/[^\d+]/g, "")}`} className="hover:text-on-brand">{CONTACT.phone}</a></p>}
            </address>
          )}
        </div>

        {columns(services).map((c) => (
          <nav key={c.title} aria-label={c.title}>
            <h2 className="text-sm font-bold uppercase tracking-wider">{c.title}</h2>
            <ul className="mt-4 space-y-2.5 text-sm text-on-brand/70">
              {c.links.map(([label, href]) => (
                <li key={label}><Link href={href} className="hover:text-on-brand">{label}</Link></li>
              ))}
            </ul>
          </nav>
        ))}
      </div>

      <div className="border-t border-canvas/15">
        <div className="container-page flex flex-col gap-3 py-5 text-sm text-on-brand/60 sm:flex-row sm:items-center sm:justify-between">
          <p>{copyright}</p>
          {social.length > 0 && (
            <ul className="flex flex-wrap gap-x-5 gap-y-2">
              {social.map((s) => (
                <li key={s.label + s.url}><a href={s.url} target="_blank" rel="noopener noreferrer" className="hover:text-on-brand">{s.label}</a></li>
              ))}
            </ul>
          )}
        </div>
      </div>
    </footer>
  );
}
