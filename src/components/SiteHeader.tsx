import Image from "next/image";
import Link from "next/link";
import { ownImage } from "./Photo";
import { SITE_NAME } from "@/lib/site";
import { AccountMenu } from "./AccountMenu";
import { LoginMenu } from "./LoginMenu";
import { ServicesMenu } from "./ServicesMenu";
import { MobileMenu } from "./MobileMenu";

export function SiteHeader({ services, logoUrl }: { services: { slug: string; name: string }[]; logoUrl: string | null }) {
  return (
    // Light frosted glass: mostly see-through white, strong blur + saturation, a soft top highlight and hairline shadow.
    // -mb-16 lets the page slide under the header (the site layout pads it back), so the homepage hero shows through it.
    <header className="sticky top-0 z-30 -mb-16 border-b border-line/50 bg-canvas/55 shadow-[inset_0_1px_0_rgb(255_255_255/0.7),0_1px_12px_rgb(0_0_0/0.04)] backdrop-blur-xl backdrop-saturate-150">
      <div className="container-page flex h-16 items-center justify-between gap-4">
        <Link href="/" className="flex items-center gap-2 text-lg font-extrabold tracking-tight text-brand">
          {logoUrl ? (
            <Image src={logoUrl} alt={SITE_NAME} width={200} height={40} priority unoptimized={!ownImage(logoUrl)} className="h-10 w-auto max-w-[200px] object-contain" />
          ) : (
            <>
              <span className="grid h-8 w-8 place-items-center rounded-xl bg-brand text-sm text-on-brand">P</span>
              <span>PhonePhotography</span>
            </>
          )}
        </Link>
        <nav className="hidden items-center gap-8 text-sm font-medium lg:flex">
          <Link href="/" className="hover:text-brand">Home</Link>
          <ServicesMenu services={services} />
          <Link href="/locations" className="hover:text-brand">Locations</Link>
          <Link href="/blog" className="hover:text-brand">Blog</Link>
          <Link href="/earn" className="hover:text-brand">Earn</Link>
          <Link href="/contact-us" className="hover:text-brand">Contact</Link>
        </nav>
        <div className="hidden items-center gap-2 lg:flex">
          <AccountMenu>
            <Link href="/photographer/register" className="btn-outline btn-sm">Become a Photographer</Link>
            <LoginMenu />
          </AccountMenu>
        </div>
        <MobileMenu services={services} />
      </div>
    </header>
  );
}
