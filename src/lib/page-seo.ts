/** Admin-editable H1, title and meta description (Admin > Page Details), stored in site_settings as `page:<path>`. */
export type PageEdits = { h1?: string; title?: string; description?: string };

export const PAGE_KEY = "page:";

/** Fixed public pages that can be edited, in menu order. Service pages are added from the services table. */
export const EDITABLE_PAGES = [
  { path: "/", label: "Home" },
  { path: "/about-us", label: "About Us" },
  { path: "/services", label: "Services" },
  { path: "/locations", label: "Locations" },
  { path: "/phone-photographers", label: "Browse photographers" },
  { path: "/search", label: "Search results (not indexed)" },
  { path: "/blog", label: "Blog" },
  { path: "/earn", label: "Earn" },
  { path: "/contact-us", label: "Contact Us" },
  { path: "/terms-and-conditions", label: "Terms & Conditions" },
  { path: "/privacy-policy", label: "Privacy Policy" },
] as const;

export function parseEdits(value: string | null | undefined): PageEdits {
  try {
    return value ? (JSON.parse(value) as PageEdits) : {};
  } catch {
    return {};
  }
}
