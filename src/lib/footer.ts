/** Footer copyright line and social links: admin-editable (site_settings), with these built-in defaults. */
export type SocialLink = { label: string; url: string };

export const DEFAULT_COPYRIGHT = "© 2026 PhonePhotography.in. All rights reserved.";
export const DEFAULT_SOCIAL: SocialLink[] = [
  { label: "Instagram", url: "https://instagram.com" },
  { label: "YouTube", url: "https://youtube.com" },
  { label: "Facebook", url: "https://facebook.com" },
];
export const SOCIAL_MAX = 12;

/** Any stored value -> safe links: only entries with a name and an http(s) URL survive. */
export function socialList(value: unknown): SocialLink[] {
  if (!Array.isArray(value)) return [];
  return value.flatMap((x): SocialLink[] =>
    x && typeof x.label === "string" && typeof x.url === "string" && /^https?:\/\//i.test(x.url) ? [{ label: x.label, url: x.url }] : []);
}

/** Stored footer value (JSON array) -> links. No saved value = defaults. */
export function parseSocial(raw: string | null | undefined): SocialLink[] {
  if (raw == null || raw === "") return DEFAULT_SOCIAL;
  try {
    const list: unknown = JSON.parse(raw);
    return Array.isArray(list) ? socialList(list) : DEFAULT_SOCIAL;
  } catch {
    return DEFAULT_SOCIAL;
  }
}
