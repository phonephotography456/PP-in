import "server-only";
import { and, eq } from "drizzle-orm";
import { areas, cities } from "@/db/schema";
import { isUuid } from "@/lib/admin-data";
import type { Tx } from "@/lib/resolve";

/**
 * The area chosen in a form, checked: it must exist, belong to `cityId` and, unless it is already saved
 * (`current`), that city must be enabled. No choice (or no city) = null. Throws the message to show on a wrong choice.
 */
export async function checkArea(tx: Tx, cityId: string | null, raw: FormDataEntryValue | null, current: string | null = null): Promise<string | null> {
  if (!cityId || !isUuid(raw)) return null;
  const [a] = await tx.select({ active: cities.isActive }).from(areas).innerJoin(cities, eq(cities.id, areas.cityId)).where(and(eq(areas.id, raw), eq(areas.cityId, cityId)));
  if (!a || (!a.active && current !== raw)) throw new Error("That area is not available for the chosen city.");
  return raw;
}
