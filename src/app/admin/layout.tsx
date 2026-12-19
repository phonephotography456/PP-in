import type { Metadata } from "next";
import { PanelShell } from "@/components/PanelShell";
import { RoleGuard } from "@/components/RoleGuard";
import type { ReactNode } from "react";
import { getAdminBadges } from "@/lib/admin-data";
import { logout } from "./actions";

export const metadata: Metadata = { robots: { index: false, follow: false } };

// Main pages plus the two Content Management areas. A photographer's packages, portfolio and reviews live on their page. Account actions live outside the nav.
const ITEMS = [
  { href: "/admin/dashboard", label: "Dashboard" },
  { href: "/admin/photographers", label: "Photographers" },
  { href: "/admin/photographer-drafts", label: "Photographer Drafts" },
  { href: "/admin/categorisation", label: "Categorisation" },
  { href: "/admin/service-count", label: "Service count" },
  { href: "/admin/analytics", label: "Analytics" },
  { href: "/admin/ranking", label: "Ranking" },
  { href: "/admin/master-data", label: "Master Data" },
  { href: "/admin/locations", label: "Locations" },
  { href: "/admin/homepage", label: "Homepage" },
  { href: "/admin/page-details", label: "Page Details" },
  { href: "/admin/team", label: "Team" },
  { href: "/admin/contact", label: "Contact" },
  { href: "/admin/blog", label: "Content: Blog Posts" },
  { href: "/admin/landing-pages", label: "Content: Landing Pages" },
];

// Runs after the role guard; each badge counts work waiting for an admin on that page.
async function Shell({ children }: { children: ReactNode }) {
  const b = await getAdminBadges();
  const badge: Record<string, number> = { "/admin/photographers": b.photographers, "/admin/contact": b.contact };
  const items = ITEMS.map((i) => ({ ...i, badge: badge[i.href] }));
  return <PanelShell title="Admin panel" items={items} logout={logout}>{children}</PanelShell>;
}

export default function AdminLayout({ children }: LayoutProps<"/admin">) {
  return (
    <RoleGuard role="admin" loginPath="/login">
      <Shell>{children}</Shell>
    </RoleGuard>
  );
}
