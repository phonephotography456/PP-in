import { and, asc, eq } from "drizzle-orm";
import { areas, cities, states } from "@/db/schema";
import { withAnon } from "@/db/with-anon";
import { isUuid } from "@/lib/admin-data";

/** Areas of one enabled city (GET /api/areas?city=<id>), for the area pickers of the photographer and admin forms. */
export async function GET(req: Request) {
  const city = new URL(req.url).searchParams.get("city");
  if (!isUuid(city)) return Response.json([], { status: 400 });
  const rows = await withAnon((tx) =>
    tx.select({ id: areas.id, name: areas.name, pincode: areas.pincode }).from(areas)
      .innerJoin(cities, eq(cities.id, areas.cityId)).innerJoin(states, eq(states.id, cities.stateId))
      .where(and(eq(areas.cityId, city as string), eq(cities.isActive, true), eq(states.isActive, true)))
      .orderBy(asc(areas.name)));
  return Response.json(rows, { headers: { "Cache-Control": "public, max-age=300" } });
}
