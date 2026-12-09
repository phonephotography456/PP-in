import { pgTable, uuid, varchar, text, jsonb, boolean, timestamp } from "drizzle-orm/pg-core";
import { contentStatusEnum } from "./enums";
import { teamMembers } from "./team_members";

export const blogPosts = pgTable("blog_posts", {
  id: uuid("id").primaryKey().defaultRandom(),
  title: varchar("title", { length: 200 }).notNull(),
  slug: varchar("slug", { length: 120 }).notNull().unique(),
  excerpt: text("excerpt"),
  featuredImageUrl: text("featured_image_url"),
  content: jsonb("content").notNull(),
  seoTitle: varchar("seo_title", { length: 200 }),
  metaDescription: varchar("meta_description", { length: 300 }),
  authorId: uuid("author_id").references(() => teamMembers.id, { onDelete: "set null" }),
  reviewerId: uuid("reviewer_id").references(() => teamMembers.id, { onDelete: "set null" }),
  isIndexable: boolean("is_indexable").default(true).notNull(),
  status: contentStatusEnum("status").default("draft").notNull(),
  publishedAt: timestamp("published_at", { withTimezone: true }),
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).defaultNow().notNull(),
});
