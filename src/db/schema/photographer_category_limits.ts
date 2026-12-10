import { integer, pgTable } from "drizzle-orm/pg-core";
import { photographerCategoryEnum } from "./enums";

/** Per category: how many services a photographer may offer. Null = no limit (0050). */
export const photographerCategoryLimits = pgTable("photographer_category_limits", {
  category: photographerCategoryEnum("category").primaryKey(),
  maxServices: integer("max_services"),
});
