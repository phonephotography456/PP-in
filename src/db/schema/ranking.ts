import { boolean, integer, pgTable, timestamp, uuid, varchar } from "drizzle-orm/pg-core";
import { packages } from "./packages";
import { photographers } from "./photographers";
import { services } from "./services";

/** Ranking engine tables (migration 0055, docs/RANKING_ENGINE.md). */
export const rankingRules = pgTable("ranking_rules", {
  key: varchar("key", { length: 30 }).primaryKey(),
  priority: integer("priority").notNull(),
  enabled: boolean("enabled").notNull().default(true),
});

/** Written only by the database function refresh_package_rank(). */
export const packageRank = pgTable("package_rank", {
  packageId: uuid("package_id").primaryKey().references(() => packages.id, { onDelete: "cascade" }),
  position: integer("position").notNull(),
});

export const sponsoredPlacements = pgTable("sponsored_placements", {
  id: uuid("id").primaryKey().defaultRandom(),
  photographerId: uuid("photographer_id").notNull().references(() => photographers.id, { onDelete: "cascade" }),
  serviceId: uuid("service_id").references(() => services.id, { onDelete: "cascade" }),
  priority: integer("priority").notNull().default(0),
  startsAt: timestamp("starts_at", { withTimezone: true }).notNull(),
  endsAt: timestamp("ends_at", { withTimezone: true }).notNull(),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
});
