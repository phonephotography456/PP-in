import { pgTable, uuid, varchar, timestamp, primaryKey, index } from "drizzle-orm/pg-core";
import { cities } from "./cities";
import { states } from "./states";

/** Former city slugs (migration 0072), filled by a trigger on cities.slug; city URLs of an old slug redirect permanently. */
export const citySlugRedirects = pgTable(
  "city_slug_redirects",
  {
    stateId: uuid("state_id").notNull().references(() => states.id, { onDelete: "cascade" }),
    oldSlug: varchar("old_slug", { length: 100 }).notNull(),
    cityId: uuid("city_id").notNull().references(() => cities.id, { onDelete: "cascade" }),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (t) => [primaryKey({ columns: [t.stateId, t.oldSlug] }), index("city_slug_redirects_city_idx").on(t.cityId)],
);
