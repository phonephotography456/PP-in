import "server-only";
import { and, asc, desc, eq, sql, type SQL } from "drizzle-orm";
import { cities, packageRank, packages, photographers, services, sponsoredPlacements, states } from "@/db/schema";
import type { Tx } from "@/lib/resolve";

/** Query side of the ranking engine (docs/RANKING_ENGINE.md). The order itself is computed in the database. */

/** A photographer's 3rd package waits until every other photographer has had their first 2 (about one page). */
export const MAX_PER_PHOTOGRAPHER = 2;
/** Sponsored cards at the top of one result list, one per sponsor. */
export const SPONSORED_SLOTS = 2;

/** Stored position; a package not ranked yet goes last (then by price). Use with a left join on packageRank. */
export const rankPosition = sql<number>`coalesce(${packageRank.position}, 2147483647)`;

/** A photographer's best ranked published package (of one service, when given): orders the photographer lists. */
export const photographerPositions = (tx: Tx, service?: string) =>
  // One grouped pass joined to the list, not a correlated subquery run once per photographer before the LIMIT.
  tx.select({ photographerId: sql<string>`${packages.photographerId}`.as("ranked_photographer_id"), best: sql<number>`min(${packageRank.position})`.as("best") })
    .from(packageRank)
    .innerJoin(packages, eq(packages.id, packageRank.packageId))
    .innerJoin(services, eq(services.id, packages.serviceId))
    .where(and(eq(packages.status, "published"), eq(services.status, "active"), service ? eq(services.slug, service) : undefined))
    .groupBy(packages.photographerId)
    .as("positions");

/**
 * Step 1 of a result page: only the ids, filtered and ordered. Card details are loaded afterwards for these ids alone.
 * sort "price" = plain cheapest first; anything else = recommended (sponsored, then stored rank).
 * total = all matches, counted in the same pass (window before LIMIT). A page past the end has no rows: total 0.
 */
export async function pickPackageIds(tx: Tx, where: SQL, sort: string | undefined, limit: number, offset: number) {
  const byPrice = sort === "price";
  const matched = tx
    .select({
      id: packages.id,
      price: sql<string>`${packages.offerPrice}`.as("price"),
      pos: rankPosition.as("pos"),
      nth: sql<number>`row_number() over (partition by ${photographers.id} order by ${rankPosition}, ${packages.offerPrice}, ${packages.id})`.as("nth"),
      sponsor: sql<number | null>`(select max(sp.priority) from ${sponsoredPlacements} sp where sp.photographer_id = "photographers"."id"
        and (sp.service_id is null or sp.service_id = "packages"."service_id") and now() between sp.starts_at and sp.ends_at)`.as("sponsor"),
    })
    .from(packages)
    .innerJoin(photographers, eq(photographers.id, packages.photographerId))
    .innerJoin(services, eq(services.id, packages.serviceId))
    .innerJoin(cities, eq(cities.id, photographers.cityId))
    .innerJoin(states, eq(states.id, photographers.stateId))
    .leftJoin(packageRank, eq(packageRank.packageId, packages.id))
    .where(where)
    .as("matched");

  // Slot 1, 2… for the best package of each running sponsor (matching these filters); null for everything else.
  const eligible = sql`(${matched.sponsor} is not null and ${matched.nth} = 1)`;
  const slotted = tx
    .select({
      id: matched.id, price: matched.price, pos: matched.pos, nth: matched.nth,
      slot: sql<number | null>`case when ${eligible} then row_number() over (partition by ${eligible} order by ${matched.sponsor} desc, ${matched.pos}) end`.as("slot"),
    })
    .from(matched)
    .as("slotted");

  const sponsored = sql<boolean>`coalesce(${slotted.slot} <= ${SPONSORED_SLOTS}, false)`;
  const rows = await tx
    .select({ id: slotted.id, sponsored, total: sql<number>`count(*) over ()::int` })
    .from(slotted)
    .orderBy(
      ...(byPrice
        ? [asc(slotted.price), asc(slotted.pos), asc(slotted.id)]
        : [desc(sponsored), sql`case when ${sponsored} then ${slotted.slot} end`, sql`(${slotted.nth} - 1) / ${sql.raw(String(MAX_PER_PHOTOGRAPHER))}`, asc(slotted.pos), asc(slotted.price), asc(slotted.id)]),
    )
    .limit(limit)
    .offset(offset);
  return { picked: rows.map((r) => ({ id: r.id, sponsored: !byPrice && r.sponsored })), total: rows[0]?.total ?? 0 };
}
