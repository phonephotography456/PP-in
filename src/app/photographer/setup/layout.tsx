import Link from "next/link";
import { RoleGuard } from "@/components/RoleGuard";
import { logout } from "../(panel)/actions";

export const metadata = { title: "Set up your profile" };

// Focused setup screen: no panel menu, only the logo and Sign out, until the 5 steps are done.
export default function SetupLayout({ children }: LayoutProps<"/photographer/setup">) {
  return (
    <div className="min-h-screen bg-surface">
      <header className="border-b border-line bg-canvas">
        <div className="mx-auto flex h-16 max-w-3xl items-center justify-between px-5">
          <Link href="/" className="flex items-center gap-2 text-lg font-extrabold tracking-tight text-brand">
            <span className="grid h-8 w-8 place-items-center rounded-xl bg-brand text-sm text-on-brand">P</span>
            PhonePhotography
          </Link>
          <form action={logout}><button className="text-sm font-medium text-muted hover:text-ink">Sign out</button></form>
        </div>
      </header>
      <RoleGuard role="photographer" loginPath="/photographer/login">
        <main className="mx-auto max-w-3xl px-5 py-8 sm:py-12">{children}</main>
      </RoleGuard>
    </div>
  );
}
