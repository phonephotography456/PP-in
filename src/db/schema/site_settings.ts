import { pgTable, text, timestamp } from "drizzle-orm/pg-core";

/** Site-wide admin settings (branding). Key/value; a missing key means the built-in default is used. */
export const siteSettings = pgTable("site_settings", {
  key: text("key").primaryKey(),
  value: text("value").notNull(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).defaultNow().notNull(),
});
