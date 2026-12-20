import { notFound } from "next/navigation";
import { decodeVariant, type Variant } from "./query-variant";
import { capVariantLife } from "./variant-life";

/** The <page>.<mask> segment of a /q-variant route, or a 404 (the build placeholder "_" and any hand-typed value). */
export async function variantOrNotFound(v: string): Promise<Variant> {
  await capVariantLife();
  const variant = decodeVariant(v);
  if (!variant) notFound();
  return variant;
}
