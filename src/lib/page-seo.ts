/** Admin-editable H1, text under it, title and meta description (Admin > Page Details), stored in site_settings as `page:<path>`. */
export type PageEdits = { h1?: string; text?: string; title?: string; description?: string; banner?: string };

export const PAGE_KEY = "page:";
/** Written content below the cards: its own key, so the SEO fields are read without the whole document. */
export const CONTENT_KEY = "content:";
/** Admin FAQs of a page: its own key (a JSON list of {q, a}), shown below the written content with FAQPage markup. */
export const FAQ_KEY = "faq:";
export type PageFaq = { q: string; a: string };
export const FAQ_MAX = 20;
export const FAQ_Q_MAX = 200;
export const FAQ_A_MAX = 1500;

/** The stored FAQ list, tolerant of bad JSON: only complete, bounded pairs survive. */
export function parseFaqs(value: string | null | undefined): PageFaq[] {
  try {
    const list: unknown = value ? JSON.parse(value) : [];
    if (!Array.isArray(list)) return [];
    return list
      .filter((f): f is PageFaq => typeof f?.q === "string" && typeof f?.a === "string" && !!f.q.trim() && !!f.a.trim())
      .slice(0, FAQ_MAX)
      .map((f) => ({ q: f.q.trim().slice(0, FAQ_Q_MAX), a: f.a.trim().slice(0, FAQ_A_MAX) }));
  } catch {
    return [];
  }
}

/** Service, state and city pages take written content; the fixed pages do not. */
export const hasContent = (path: string) => path.startsWith("/services/") || path.startsWith("/phone-photographers/");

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
