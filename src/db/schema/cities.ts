import {
  pgTable,
  uuid,
  varchar,
  text,
  boolean,
  timestamp,
  integer,
  uniqueIndex,
  index,
  foreignKey,
} from "drizzle-orm/pg-core";
import { states } from "./states";

export const cities = pgTable(
  "cities",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    stateId: uuid("state_id")
      .notNull()
      .references(() => states.id, { onDelete: "cascade" }),
    name: varchar("name", { length: 100 }).notNull(),
    slug: varchar("slug", { length: 100 }).notNull(),
    imageUrl: text("image_url"),
    /** Page hero (admin): banner image and custom H1; NULL = auto heading. */
    bannerImageUrl: text("banner_image_url"),
    heading: varchar("heading", { length: 200 }),
    /** Bottom paragraph (admin); NULL = automatic intro. */
    introText: text("intro_text"),
    /** Page hero description; NULL = auto intro only. */
    description: text("description"),
    isActive: boolean("is_active").default(true).notNull(),
    sortOrder: integer("sort_order").default(0).notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    uniqueIndex("cities_state_slug_unique").on(table.stateId, table.slug),
    index("cities_state_id_idx").on(table.stateId),
    index("cities_is_active_idx").on(table.isActive),
  ]
);