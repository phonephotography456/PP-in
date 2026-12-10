import { Suspense } from "react";
import { redirect } from "next/navigation";
import { PanelShell } from "@/components/PanelShell";
import { RoleGuard } from "@/components/RoleGuard";
import { panelGate } from "@/lib/photographer";
import { logout } from "./actions";

const ITEMS = [
  { href: "/photographer/dashboard", label: "Dashboard" },
  { href: "/photographer/profile", label: "My Profile" },
  { href: "/photographer/services", label: "Services & Packages" },
  { href: "/photographer/portfolio", label: "My Portfolio" },
  { href: "/photographer/reviews", label: "Reviews" },
  { href: "/photographer/settings", label: "Account Settings" },
  { href: "/photographer/contact", label: "Contact" },
];

/**
 * New photographers finish the 5-step setup before any panel page opens, and a deactivated account only gets the
 * contact page. Rendered beside the page, not above it, so this check and the page's own queries run at the same time
 * instead of one after the other.
 */
async function SetupGate() {
  const gate = await panelGate();
  if (gate === "setup") redirect("/photographer/setup");
  if (gate === "deactivated") redirect("/photographer/deactivated");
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
