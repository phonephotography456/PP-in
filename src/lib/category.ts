import { sql } from "drizzle-orm";
import { photographers } from "@/db/schema";
import type { Category } from "@/lib/format";

/** The photographer's category as shown: New turns into Level 1 once its 30 days are over (0050). */
export const effectiveCategory = sql<Category>`public.effective_photographer_category(${photographers.category}, ${photographers.newUntil})`;
