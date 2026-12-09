import { Suspense } from "react";
import { redirect } from "next/navigation";
import { PanelShell } from "@/components/PanelShell";
import { RoleGuard } from "@/components/RoleGuard";
import { isOnboarded } from "@/lib/photographer";
import { logout } from "./actions";

const ITEMS = [
  { href: "/photographer/dashboard", label: "Dashboard" },
  { href: "/photographer/profile", label: "My Profile" },
  { href: "/photographer/services", label: "Services & Packages" },
  { href: "/photographer/portfolio", label: "My Portfolio" },
  { href: "/photographer/settings", label: "Account Settings" },
];

/**
 * New photographers finish the 5-step setup before any panel page opens. Rendered beside the page, not above it, so
 * this check and the page's own queries run at the same time instead of one after the other.
 */
async function SetupGate() {
  if (!(await isOnboarded())) redirect("/photographer/setup");
  return null;
}

export default function PhotographerLayout({ children }: LayoutProps<"/photographer">) {
  return (
    <RoleGuard role="photographer" loginPath="/photographer/login">
      <Suspense><SetupGate /></Suspense>
      <PanelShell title="Photographer panel" items={ITEMS} logout={logout}>{children}</PanelShell>
    </RoleGuard>
  );
}
