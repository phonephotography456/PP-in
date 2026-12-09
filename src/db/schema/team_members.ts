import { pgTable, uuid, varchar, text, jsonb, boolean, integer, timestamp } from "drizzle-orm/pg-core";

/** Editors and moderators credited on blog posts (author box). `social`: [{ label, url }]. */
export const teamMembers = pgTable("team_members", {
  id: uuid("id").primaryKey().defaultRandom(),
  name: varchar("name", { length: 120 }).notNull(),
  role: varchar("role", { length: 20, enum: ["editor", "moderator"] }).notNull(),
  imageUrl: text("image_url"),
  bio: text("bio"),
  social: jsonb("social").$type<{ label: string; url: string }[]>().default([]).notNull(),
  isActive: boolean("is_active").default(true).notNull(),
  sortOrder: integer("sort_order").default(0).notNull(),
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).defaultNow().notNull(),
});
