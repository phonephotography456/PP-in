import Image from "next/image";
import Link from "next/link";
import type { ReactNode } from "react";
import type { Portal } from "./AuthForm";

type ShellProps = { title: string; subtitle: string; children: ReactNode };

// Split-screen frames for the auth pages: each portal gets its own look so users and photographers never confuse them.
export function AuthLayout({ portal, ...props }: ShellProps & { portal: Portal }) {
  if (portal === "photographer") return <PhotographerShell {...props} />;
  if (portal === "customer") return <CustomerShell {...props} />;
  return <AdminShell {...props} />;
}

function Logo({ dark = false }: { dark?: boolean }) {
  return (
    <Link href="/" className={`flex items-center gap-2 text-lg font-extrabold tracking-tight ${dark ? "text-on-brand" : "text-brand"}`}>
      <span className={`grid h-8 w-8 place-items-center rounded-xl text-sm ${dark ? "bg-canvas text-ink" : "bg-brand text-on-brand"}`}>P</span>
      PhonePhotography
    </Link>
  );
}

function Check() {
  return (
    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round" aria-hidden className="mt-0.5 shrink-0">
      <path d="M20 6 9 17l-5-5" />
    </svg>
  );
}

function Heading({ title, subtitle, dark = false }: { title: string; subtitle: string; dark?: boolean }) {
  return (
    <header className="mb-8">
      <h1 className="text-3xl font-extrabold leading-tight tracking-tight sm:text-4xl">{title}</h1>
      <p className={`mt-2 ${dark ? "text-on-brand/60" : "text-muted"}`}>{subtitle}</p>
    </header>
  );
}

/* ---- Customers: light, wedding photo collage on the left ---- */
const CUSTOMER_PERKS = ["Verified smartphone photographers", "Honest reviews from real customers", "Contact directly on WhatsApp or phone"];

function CustomerShell({ title, subtitle, children }: ShellProps) {
  return (
    <main className="grid min-h-screen flex-1 grid-cols-1 bg-canvas lg:grid-cols-2">
      <aside className="relative hidden overflow-hidden bg-ink lg:block">
        <div className="grid h-full grid-cols-5 grid-rows-2 gap-1.5 p-1.5">
          <div className="relative col-span-3 row-span-2 overflow-hidden">
            <Image src="/auth/customer-main.webp" alt="Couple celebrating at their wedding" fill priority sizes="30vw" className="object-cover" />
          </div>
          <div className="relative col-span-2 overflow-hidden">
            <Image src="/auth/customer-2.webp" alt="Bride and groom on the beach" fill sizes="20vw" className="object-cover" />
          </div>
          <div className="relative col-span-2 overflow-hidden">
            <Image src="/auth/customer-3.webp" alt="Bride holding a bouquet" fill sizes="20vw" className="object-cover" />
          </div>
        </div>
        <div className="absolute inset-0 bg-gradient-to-t from-scrim/85 via-scrim/25 to-transparent" />
        <div className="absolute inset-x-0 bottom-0 p-10 text-on-brand xl:p-14">
          <span className="badge bg-canvas/15 text-on-brand backdrop-blur">For customers</span>
          <p className="mt-4 max-w-md text-4xl font-extrabold leading-tight tracking-tight">Every moment, beautifully captured.</p>
          <ul className="mt-6 space-y-2.5 text-sm text-on-brand/90">
            {CUSTOMER_PERKS.map((p) => <li key={p} className="flex gap-2.5"><Check />{p}</li>)}
          </ul>
        </div>
      </aside>

      <section className="flex flex-col">
        <div className="relative h-44 overflow-hidden lg:hidden">
          <Image src="/auth/customer-main.webp" alt="" fill priority sizes="100vw" className="object-cover" />
          <div className="absolute inset-0 bg-gradient-to-t from-scrim/70 to-transparent" />
          <p className="absolute bottom-4 left-5 text-xl font-extrabold text-on-brand">Every moment, beautifully captured.</p>
        </div>
        <div className="flex items-center justify-between gap-4 px-5 py-5 sm:px-10">
          <Logo />
          <Link href="/photographer/login" className="text-sm font-medium text-muted hover:text-ink">
            <span className="whitespace-nowrap font-semibold text-ink underline underline-offset-4">Photographer log in</span>
          </Link>
        </div>
        <div className="flex flex-1 items-center justify-center px-5 pb-12 pt-4 sm:px-10">
          <div className="w-full max-w-md">
            <Heading title={title} subtitle={subtitle} />
            {children}
          </div>
        </div>
      </section>
    </main>
  );
}

/* ---- Photographers: dark studio look, photographer at work on the right ---- */
const PHOTOGRAPHER_STEPS = [
  ["Create your profile", "Add your phone, services and city."],
  ["Get approved", "Our team reviews and publishes you."],
  ["List your packages", "Basic, Standard and Premium, your prices."],
  ["Get enquiries", "Customers WhatsApp or call you directly."],
];

function PhotographerShell({ title, subtitle, children }: ShellProps) {
  return (
    <main className="grid min-h-screen flex-1 grid-cols-1 bg-scrim text-on-brand lg:grid-cols-[1fr_1.1fr]">
      <section className="flex flex-col">
        <div className="relative h-44 overflow-hidden lg:hidden">
          <Image src="/auth/photographer-main.webp" alt="" fill priority sizes="100vw" className="object-cover" />
          <div className="absolute inset-0 bg-gradient-to-t from-scrim to-scrim/10" />
          <p className="absolute bottom-4 left-5 text-xl font-extrabold">Turn your phone camera into income.</p>
        </div>
        <div className="flex items-center justify-between gap-4 px-5 py-5 sm:px-10">
          <Logo dark />
          <span className="badge hidden border border-on-brand/20 sm:inline bg-transparent font-semibold uppercase tracking-wider text-on-brand/80">Photographer portal</span>
        </div>
        <div className="flex flex-1 items-center justify-center px-5 pb-12 pt-4 sm:px-10">
          <div className="w-full max-w-md">
            <Heading title={title} subtitle={subtitle} dark />
            {children}
            <p className="mt-10 border-t border-on-brand/10 pt-6 text-sm text-on-brand/50">
              Looking to hire a photographer?{" "}
              <Link href="/reviewer/login" className="font-semibold text-on-brand underline underline-offset-4">Customer log in</Link>
            </p>
          </div>
        </div>
      </section>

      <aside className="relative hidden overflow-hidden lg:block">
        <Image src="/auth/photographer-main.webp" alt="Photographer shooting on the street" fill priority sizes="55vw" className="object-cover" />
        <div className="absolute inset-0 bg-gradient-to-r from-scrim via-scrim/40 to-scrim/10" />
        <div className="absolute inset-0 bg-gradient-to-t from-scrim/90 via-transparent to-transparent" />
        <div className="absolute right-10 top-10 hidden w-44 rotate-3 border-4 border-canvas shadow-xl xl:block">
          <div className="relative aspect-[4/5]">
            <Image src="/auth/photographer-2.webp" alt="" fill sizes="176px" className="object-cover" />
          </div>
        </div>
        <div className="absolute inset-x-0 bottom-0 p-10 xl:p-14">
          <p className="max-w-lg text-4xl font-extrabold leading-tight tracking-tight">Turn your phone camera into income.</p>
          <ol className="mt-8 grid max-w-xl grid-cols-2 gap-x-6 gap-y-5">
            {PHOTOGRAPHER_STEPS.map(([h, d], i) => (
              <li key={h} className="flex gap-3">
                <span className="grid h-7 w-7 shrink-0 place-items-center rounded-xl bg-canvas text-xs font-extrabold text-ink">{i + 1}</span>
                <span>
                  <span className="block text-sm font-semibold">{h}</span>
                  <span className="block text-xs text-on-brand/65">{d}</span>
                </span>
              </li>
            ))}
          </ol>
        </div>
      </aside>
    </main>
  );
}

/* ---- Admin: plain centred card ---- */
function AdminShell({ title, subtitle, children }: ShellProps) {
  return (
    <main className="grid min-h-screen flex-1 place-items-center bg-surface px-5 py-12">
      <div className="card w-full max-w-md p-8 sm:p-10">
        <div className="mb-8"><Logo /></div>
        <Heading title={title} subtitle={subtitle} />
        {children}
      </div>
    </main>
  );
}
