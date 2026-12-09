import { pgTable, uuid, varchar, text, boolean, timestamp } from "drizzle-orm/pg-core";

/** Messages sent from the public Contact Us form. Admins read, mark as read and delete them. */
export const contactMessages = pgTable("contact_messages", {
  id: uuid("id").primaryKey().defaultRandom(),
  name: varchar("name", { length: 120 }).notNull(),
  email: varchar("email", { length: 254 }).notNull(),
  phone: varchar("phone", { length: 20 }),
  subject: varchar("subject", { length: 150 }).notNull(),
  message: text("message").notNull(),
  isRead: boolean("is_read").default(false).notNull(),
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
});
