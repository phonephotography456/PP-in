import { pgTable, uuid, varchar, char, timestamp, index } from "drizzle-orm/pg-core";
import { packageLevelEnum } from "./enums";
import { photographers } from "./photographers";
import { services } from "./services";
import { packages } from "./packages";

/**
 * Call / WhatsApp leads (migration 0051). service, package and level are null for profile header / listing contacts.
 * dedupKey makes repeat clicks by one visitor on the same package and channel count once per IST day.
 */
export const contactLeads = pgTable(
  "contact_leads",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    photographerId: uuid("photographer_id").notNull().references(() => photographers.id, { onDelete: "cascade" }),
    serviceId: uuid("service_id").references(() => services.id, { onDelete: "set null" }),
    packageId: uuid("package_id").references(() => packages.id, { onDelete: "set null" }),
    level: packageLevelEnum("level"),
    channel: varchar("channel", { length: 10 }).$type<"whatsapp" | "call">().notNull(),
    dedupKey: char("dedup_key", { length: 64 }).notNull().unique(),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (t) => [
    index("contact_leads_photographer_created_idx").on(t.photographerId, t.createdAt.desc()),
    index("contact_leads_created_idx").on(t.createdAt.desc()),
  ],
);
