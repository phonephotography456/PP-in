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
  type AnyPgColumn,
} from "drizzle-orm/pg-core";
import { photographerCategoryEnum, photographerStatusEnum } from "./enums";
import { states } from "./states";
import { cities } from "./cities";
import { areas } from "./areas";

export const photographers = pgTable(
  "photographers",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    userId: uuid("user_id").notNull(),
    businessName: varchar("business_name", { length: 150 }).notNull(),
    slug: varchar("slug", { length: 150 }).notNull(),
    profilePhotoUrl: text("profile_photo_url"),
    logoUrl: text("logo_url"),
    bannerUrl: text("banner_url"),
    about: text("about"),
    phone: varchar("phone", { length: 20 }),
    whatsapp: varchar("whatsapp", { length: 20 }),
    email: varchar("email", { length: 255 }),
    instagramUrl: text("instagram_url"),
    youtubeUrl: text("youtube_url"),
    websiteUrl: text("website_url"),
    stateId: uuid("state_id").references(() => states.id, { onDelete: "set null" }),
    cityId: uuid("city_id").references(() => cities.id, { onDelete: "set null" }),
    /** Locality inside the city (migration 0071); the DB checks it belongs to city_id. */
    areaId: uuid("area_id").references((): AnyPgColumn => areas.id, { onDelete: "set null" }),
    /** Place typed by the photographer when their city is not listed (city_id stays null until an admin picks one). */
    otherCity: varchar("other_city", { length: 100 }),
    status: photographerStatusEnum("status").default("pending").notNull(),
    isProfileComplete: boolean("is_profile_complete").default(false).notNull(),
    /** False until a new photographer finishes the 5-step setup (existing rows were set to true). */
    onboardingCompleted: boolean("onboarding_completed").default(false).notNull(),
    /** True for a photographer imported from Excel until an admin publishes it (Admin > Photographer Drafts). Admin-only (guard_photographer_privileged_columns). */
    isDraft: boolean("is_draft").default(false).notNull(),
    /** Set by the DB trigger stamp_photographer_review_dates only: setup finished / status last became approved. */
    submittedAt: timestamp("submitted_at", { withTimezone: true }),
    approvedAt: timestamp("approved_at", { withTimezone: true }),
    /** Stored category; read it through public.effective_photographer_category (New turns into Level 1 after new_until). */
    category: photographerCategoryEnum("category").default("new").notNull(),
    /** End of the 30 New days; set by the DB trigger stamp_photographer_new_until only. */
    newUntil: timestamp("new_until", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    uniqueIndex("photographers_user_id_unique").on(table.userId),
    uniqueIndex("photographers_slug_unique").on(table.slug),
    index("photographers_state_id_idx").on(table.stateId),
    index("photographers_city_id_idx").on(table.cityId),
    index("photographers_area_id_idx").on(table.areaId),
  ]
);