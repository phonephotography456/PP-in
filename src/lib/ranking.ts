import "server-only";
import { asc, desc, eq, sql, type SQL } from "drizzle-orm";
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
export const photographerPosition = (service?: string) =>
  sql`(select min(r.position) from package_rank r join packages k on k.id = r.package_id join services s on s.id = k.service_id
    where k.photographer_id = "photographers"."id" and k.status = 'published' and s.status = 'active'${service ? sql` and s.slug = ${service}` : sql``}) asc nulls last`;

/**
 * Step 1 of a result page: only the ids, filtered and ordered. Card details are loaded afterwards for these ids alone.
 * sort "price" = plain cheapest first; anything else = recommended (sponsored, then stored rank).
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
    .select({ id: slotted.id, sponsored })
    .from(slotted)
    .orderBy(
      ...(byPrice
        ? [asc(slotted.price), asc(slotted.pos), asc(slotted.id)]
        : [desc(sponsored), sql`case when ${sponsored} then ${slotted.slot} end`, sql`(${slotted.nth} - 1) / ${sql.raw(String(MAX_PER_PHOTOGRAPHER))}`, asc(slotted.pos), asc(slotted.price), asc(slotted.id)]),
    )
    .limit(limit)
    .offset(offset);
  return byPrice ? rows.map((r) => ({ ...r, sponsored: false })) : rows;
}
