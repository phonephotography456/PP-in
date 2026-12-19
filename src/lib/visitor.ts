import "server-only";
import { cookies } from "next/headers";
import { isUuid } from "@/lib/admin-data";

const VISITOR_COOKIE = "pp_vid";

/** Anonymous visitor id (httpOnly cookie, created on first use). Only ever stored as part of a hash. */
export async function visitorId() {
  const jar = await cookies();
  const existing = jar.get(VISITOR_COOKIE)?.value;
  if (existing && isUuid(existing)) return existing;
  const id = crypto.randomUUID();
  jar.set(VISITOR_COOKIE, id, { httpOnly: true, sameSite: "lax", secure: process.env.NODE_ENV === "production", path: "/", maxAge: 365 * 24 * 3600 });
  return id;
}
