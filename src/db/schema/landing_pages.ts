import { pgTable, uuid, varchar, text, jsonb, boolean, numeric, timestamp } from "drizzle-orm/pg-core";
import { contentStatusEnum } from "./enums";
import { services } from "./services";
import { states } from "./states";
import { cities } from "./cities";
import { smartphoneBrands } from "./smartphone_brands";
import { smartphoneModels } from "./smartphone_models";

export const landingPages = pgTable("landing_pages", {
  id: uuid("id").primaryKey().defaultRandom(),
  name: varchar("name", { length: 200 }).notNull(),
  slug: varchar("slug", { length: 120 }).notNull().unique(),
  bannerImageUrl: text("banner_image_url"),
  bannerHeading: varchar("banner_heading", { length: 200 }),
  bannerSubtitle: varchar("banner_subtitle", { length: 500 }),
  seoTitle: varchar("seo_title", { length: 200 }),
  metaDescription: varchar("meta_description", { length: 300 }),
  isIndexable: boolean("is_indexable").default(true).notNull(),
  status: contentStatusEnum("status").default("draft").notNull(),
  content: jsonb("content").notNull(),
  serviceId: uuid("service_id").references(() => services.id, { onDelete: "restrict" }),
  stateId: uuid("state_id").references(() => states.id, { onDelete: "restrict" }),
  cityId: uuid("city_id").references(() => cities.id, { onDelete: "restrict" }),
  minPrice: numeric("min_price", { precision: 10, scale: 2 }),
  maxPrice: numeric("max_price", { precision: 10, scale: 2 }),
  brandId: uuid("brand_id").references(() => smartphoneBrands.id, { onDelete: "restrict" }),
  modelId: uuid("model_id").references(() => smartphoneModels.id, { onDelete: "restrict" }),
  publishedAt: timestamp("published_at", { withTimezone: true }),
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).defaultNow().notNull(),
});
