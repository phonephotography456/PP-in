import type { ReactNode } from "react";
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

/** New photographers finish the 5-step setup before any panel page opens. */
async function SetupGate({ children }: { children: ReactNode }) {
  if (!(await isOnboarded())) redirect("/photographer/setup");
  return children;
}

export default function PhotographerLayout({ children }: LayoutProps<"/photographer">) {
  return (
    <RoleGuard role="photographer" loginPath="/photographer/login">
      <SetupGate>
        <PanelShell title="Photographer panel" items={ITEMS} logout={logout}>{children}</PanelShell>
      </SetupGate>
    </RoleGuard>
  );
}
