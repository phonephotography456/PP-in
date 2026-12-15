import { PRICE_RANGES } from "@/lib/format";

/**
 * Search filters only need to know which options still give results together. Instead of one row per package and phone
 * model, offers are grouped by (service, city, level, price class) and name everything by its position in the option
 * lists. Pure and import-light: the server builds these, the client matches against them, a test compares both.
 */
export type Offer = [service: number, city: number, level: number, price: number, models: number[]];

/** Price class bits: bit n = inside PRICE_RANGES[n]; BUDGET_BIT = inside the landing page's own budget. */
export const BUDGET_BIT = 1 << PRICE_RANGES.length;

/** Does this offer satisfy the price choice? `hasBudget` = the page offers its own budget as "lp". */
export function priceMatches(price: number, choice: string, hasBudget: boolean) {
  if (choice === "lp") return !hasBudget || (price & BUDGET_BIT) !== 0;
  const i = PRICE_RANGES.findIndex((r) => r.id === choice);
  return i < 0 || (price & (1 << i)) !== 0;
}
