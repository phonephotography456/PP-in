import { pgTable, uuid, varchar, char, timestamp, uniqueIndex } from "drizzle-orm/pg-core";
import { cities } from "./cities";

/**
 * Localities of a city (migration 0071), seeded from the India Post pincode directory. An area is available whenever its
 * city is active, so there is no flag here.
 */
export const areas = pgTable(
  "areas",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    cityId: uuid("city_id").notNull().references(() => cities.id, { onDelete: "cascade" }),
    name: varchar("name", { length: 120 }).notNull(),
    slug: varchar("slug", { length: 120 }).notNull(),
    pincode: char("pincode", { length: 6 }),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (t) => [uniqueIndex("areas_city_id_slug_key").on(t.cityId, t.slug)],
);
