import { pgTable, uuid, varchar, timestamp, index } from "drizzle-orm/pg-core";
import { photographers } from "./photographers";

/**
 * Former profile slugs (migration 0070). A trigger on photographers.slug fills it; profile pages redirect an old slug
 * to the photographer's current one. Points at the photographer, so repeated renames never chain.
 */
export const photographerSlugRedirects = pgTable(
  "photographer_slug_redirects",
  {
    oldSlug: varchar("old_slug", { length: 150 }).primaryKey(),
    photographerId: uuid("photographer_id").notNull().references(() => photographers.id, { onDelete: "cascade" }),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (t) => [index("photographer_slug_redirects_photographer_idx").on(t.photographerId)],
);
