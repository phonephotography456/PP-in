// Same set as RESERVED_SLUGS in src/lib/resolve.ts (that file imports the database layer, so the test keeps its own copy).
export const RESERVED = new Set([
  "about-us", "admin", "api", "apple-icon", "auth", "blog", "contact-us", "earn", "favicon", "llms", "locations", "login", "og", "og-default",
  "photographer", "photographers", "phone-photographers", "privacy-policy", "q-variant", "reviewer", "robots", "search", "services", "sitemap", "terms-and-conditions",
]);
