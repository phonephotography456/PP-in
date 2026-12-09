import "server-only";
import { and, eq, inArray, type SQL } from "drizzle-orm";
import { blogPosts, cities, landingPages, services, smartphoneBrands, smartphoneModels, states, teamMembers } from "@/db/schema";
import { socialList, type SocialLink } from "@/lib/footer";
import { inr } from "@/lib/format";
import type { Filters } from "@/lib/public";
import type { Tx } from "@/lib/resolve";

/**
 * CMS reads that take a transaction, shared by the public pages (withAnon: RLS shows published rows only) and the
 * admin preview (asAdmin: drafts too). The callers add caching / auth; nothing here bypasses RLS.
 */
export const CONTENT_STATUSES = blogPosts.status.enumValues;

export type TeamMember = { id: string; name: string; role: "editor" | "moderator"; imageUrl: string | null; bio: string | null; social: SocialLink[] };

/** A post plus its author and reviewer. Only active team members are returned (RLS + explicit predicate), so a deactivated member's credit disappears. */
export async function findBlogPost(tx: Tx, where: SQL) {
  const [p] = await tx.select().from(blogPosts).where(where).limit(1);
  if (!p) return null;
  const ids = [p.authorId, p.reviewerId].filter((x): x is string => !!x);
  const rows = ids.length
    ? await tx.select({ id: teamMembers.id, name: teamMembers.name, role: teamMembers.role, imageUrl: teamMembers.imageUrl, bio: teamMembers.bio, social: teamMembers.social })
        .from(teamMembers).where(and(inArray(teamMembers.id, ids), eq(teamMembers.isActive, true)))
    : [];
  const member = (id: string | null): TeamMember | null => {
    const r = rows.find((x) => x.id === id);
    return r ? { ...r, social: socialList(r.social) } : null;
  };
  return { ...p, author: member(p.authorId), reviewer: member(p.reviewerId) };
}
export type BlogPost = NonNullable<Awaited<ReturnType<typeof findBlogPost>>>;

/**
 * A landing page plus the listing filters it configures, as slugs the package search understands. Master data is
 * joined only while active: a filter that points at inactive data makes `filters` null (the page then shows no
 * results and is not indexed) instead of silently dropping that filter and widening the results.
 */
export async function findLandingPage(tx: Tx, where: SQL) {
  const [r] = await tx
    .select({
      page: landingPages,
      service: services.slug, serviceName: services.name,
      state: states.slug, stateName: states.name,
      city: cities.slug, cityName: cities.name,
      brand: smartphoneBrands.slug, brandName: smartphoneBrands.name,
      model: smartphoneModels.id, modelName: smartphoneModels.name,
    })
    .from(landingPages)
    .leftJoin(services, and(eq(services.id, landingPages.serviceId), eq(services.status, "active")))
    .leftJoin(states, and(eq(states.id, landingPages.stateId), eq(states.isActive, true)))
    .leftJoin(cities, and(eq(cities.id, landingPages.cityId), eq(cities.isActive, true)))
    .leftJoin(smartphoneBrands, and(eq(smartphoneBrands.id, landingPages.brandId), eq(smartphoneBrands.status, "active")))
    .leftJoin(smartphoneModels, and(eq(smartphoneModels.id, landingPages.modelId), eq(smartphoneModels.status, "active")))
    .where(where)
    .limit(1);
  if (!r) return null;
  const p = r.page;
  const valid = (!p.serviceId || r.service) && (!p.stateId || r.state) && (!p.cityId || r.city) && (!p.brandId || r.brand) && (!p.modelId || r.model);
  const min = p.minPrice === null ? undefined : Number(p.minPrice);
  const max = p.maxPrice === null ? undefined : Number(p.maxPrice);
  const filters: Filters | null = valid
    ? {
        service: r.service ?? undefined, state: r.state ?? undefined, city: r.city ?? undefined,
        phone: r.model ?? (r.brand ? `b:${r.brand}` : undefined), minPrice: min, maxPrice: max,
      }
    : null;
  return { ...p, filters, budget: budgetLabel(min, max) };
}
export type LandingPage = NonNullable<Awaited<ReturnType<typeof findLandingPage>>>;

const budgetLabel = (min?: number, max?: number) =>
  min !== undefined && max !== undefined ? `${inr(min)} – ${inr(max)}`
  : min !== undefined ? `From ${inr(min)}`
  : max !== undefined ? `Up to ${inr(max)}`
  : null;

// Public lookups repeat the RLS rule (published only) explicitly, like the rest of lib/public.ts.
export const publishedBlog = (slug: string) => and(eq(blogPosts.slug, slug), eq(blogPosts.status, "published"))!;
export const publishedLanding = (slug: string) => and(eq(landingPages.slug, slug), eq(landingPages.status, "published"))!;
