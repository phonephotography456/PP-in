import type { Metadata } from "next";
import { PanelShell } from "@/components/PanelShell";
import { RoleGuard } from "@/components/RoleGuard";
import type { ReactNode } from "react";
import { getNewContactCount } from "@/lib/admin-data";
import { logout } from "./actions";

export const metadata: Metadata = { robots: { index: false, follow: false } };

// Eight main pages plus the two Content Management areas. Account actions live outside the nav.
const ITEMS = [
  { href: "/admin/dashboard", label: "Dashboard" },
  { href: "/admin/photographers", label: "Photographers" },
  { href: "/admin/master-data", label: "Master Data" },
  { href: "/admin/locations", label: "Locations" },
  { href: "/admin/packages", label: "Packages" },
  { href: "/admin/portfolio", label: "Portfolio" },
  { href: "/admin/homepage", label: "Homepage" },
  { href: "/admin/team", label: "Team" },
  { href: "/admin/contact", label: "Contact" },
  { href: "/admin/blog", label: "Content: Blog Posts" },
  { href: "/admin/landing-pages", label: "Content: Landing Pages" },
];

// Runs after the role guard; the badge shows unread contact messages.
async function Shell({ children }: { children: ReactNode }) {
  const fresh = await getNewContactCount();
  const items = ITEMS.map((i) => (i.href === "/admin/contact" ? { ...i, badge: fresh } : i));
  return <PanelShell title="Admin panel" items={items} logout={logout}>{children}</PanelShell>;
}

export default function AdminLayout({ children }: LayoutProps<"/admin">) {
  return (
    <RoleGuard role="admin" loginPath="/login">
      <Shell>{children}</Shell>
    </RoleGuard>
  );
}
