import { getLinkableServices, getLocations } from "@/lib/public";
import { SITE_NAME, SITE_URL } from "@/lib/site";

/**
 * llms.txt — a concise, machine-readable summary of the site for LLMs.
 * Served at /llms.txt (text/plain). Lists the live services and locations from cached reads, so it stays current
 * (refreshed with the public cache) and gives LLMs real entry points instead of URL patterns only.
 */

export async function GET() {
  const [services, states] = await Promise.all([getLinkableServices(), getLocations()]);
  const serviceLines = services.map((s) => `- [${s.name} photographers](${SITE_URL}/services/${s.slug})`).join("\n");
  const locationLines = states.flatMap((st) => [
    `- [${st.name}](${SITE_URL}/phone-photographers/${st.slug})`,
    ...st.cities.map((c) => `  - [${c.name}](${SITE_URL}/phone-photographers/${st.slug}/${c.slug}): ${c.photographers} ${c.photographers === 1 ? "photographer" : "photographers"}`),
  ]).join("\n");
  const body = `# ${SITE_NAME}

${SITE_NAME} is a directory to find and compare smartphone photographers across India. Visitors browse photographers by location (state/city) and service, view profiles and service packages with prices, and contact photographers directly.

## Key sections
- / — Homepage: featured photographers and how it works
- /phone-photographers — All photographers (browse by location and service)
- /services — Service categories (e.g. wedding, portrait, product photography)
- /locations — Cities and states covered
- /phone-photographers/p/<slug> — Individual photographer profile with packages and reviews
- /services/<slug> — Photographers offering a specific service
- /phone-photographers/<state>/<city> — Photographers in a city
- /about-us — About the platform
- /contact-us — Contact details
- /privacy-policy — Privacy policy
- /terms-and-conditions — Terms and conditions

${serviceLines ? `## Services\n${serviceLines}\n\n` : ""}${locationLines ? `## Locations\n${locationLines}\n\n` : ""}## Guides
- [Blog](${SITE_URL}/blog): articles on smartphone photography, pricing and planning a shoot

## How it works
1. A visitor picks a location (state then city) and/or a service.
2. The site lists approved photographers matching those filters, sorted by relevance.
3. Visitors open a photographer profile to see their bio, service packages, prices and any reviews.
4. Clients contact photographers directly using the details on their profile.

## Sitemap
${SITE_URL}/sitemap.xml

## Robots
${SITE_URL}/robots.txt

## Notes
- Admin (/admin), photographer panel (/photographer/*), reviewer panel (/reviewer/*), /login and /api/* are not for public indexing.
- Use the sitemap above to discover all public, indexable pages.
`;

  return new Response(body, {
    headers: {
      "Content-Type": "text/plain; charset=utf-8",
      "Cache-Control": "public, max-age=3600, stale-while-revalidate=86400",
    },
  });
}
