import { pgTable, uuid, varchar, char, timestamp, index } from "drizzle-orm/pg-core";
import { photographers } from "./photographers";

/**
 * Listing-card and profile-page impressions (migration 0062). dedupKey makes repeat views by one visitor of the same
 * photographer and kind count once per IST day.
 */
export const photographerImpressions = pgTable(
  "photographer_impressions",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    photographerId: uuid("photographer_id").notNull().references(() => photographers.id, { onDelete: "cascade" }),
    kind: varchar("kind", { length: 10 }).$type<"listing" | "profile">().notNull(),
    dedupKey: char("dedup_key", { length: 64 }).notNull().unique(),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (t) => [index("photographer_impressions_photographer_created_idx").on(t.photographerId, t.createdAt.desc())],
);
