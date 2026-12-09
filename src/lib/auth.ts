import { cache } from "react";
import { redirect } from "next/navigation";
import type { User } from "@supabase/supabase-js";
import { createClient } from "@/lib/supabase/server";

export type Role = "customer" | "photographer" | "admin";

export const ROLE_HOME: Record<Role, string> = {
  admin: "/admin/dashboard",
  photographer: "/photographer/dashboard",
  customer: "/",
};

/** Role lives in app_metadata, which only the service role can write. user_metadata is never trusted. */
export function roleOf(user: Pick<User, "app_metadata"> | null | undefined): Role | null {
  const r = user?.app_metadata?.role;
  return r === "admin" || r === "photographer" || r === "customer" ? r : null;
}

/**
 * Verified user (round-trips to Supabase Auth; does not trust the cookie alone).
 * Memoised per server request with React cache(): the layout's RoleGuard and every asAdmin/asPhotographer call in the
 * same render share one Auth round trip instead of making one each. Outside a render (route handlers, server actions)
 * cache() does not memoise, so those still verify on every call.
 */
export const getUser = cache(async () => {
  const supabase = await createClient();
  const { data } = await supabase.auth.getUser();
  return data.user;
});

/** The fields of a user that panel code reads. Both the verified user and the verified token claims provide them. */
export type Principal = Pick<User, "id" | "email" | "app_metadata" | "user_metadata">;

/**
 * Read-only render path: the access token's signature and expiry are verified locally (no Auth round trip), the same
 * check proxy.ts already made. Memoised per render. A session revoked server-side stays readable until the token
 * expires, so anything that writes must use getUser() (see `strict` in requireRole).
 */
const getClaimsUser = cache(async (): Promise<Principal | null> => {
  const supabase = await createClient();
  const { data } = await supabase.auth.getClaims();
  const c = data?.claims;
  if (!c?.sub) return null;
  return { id: c.sub, email: c.email, app_metadata: c.app_metadata ?? {}, user_metadata: c.user_metadata ?? {} };
});

/**
 * Defense in depth behind proxy.ts: redirect unless the caller has the given role.
 * `strict` verifies the session with the Auth server (needed for writes); the default only checks the token locally.
 */
export async function requireRole(role: Role, loginPath: string, strict = false): Promise<Principal> {
  const user = strict ? await getUser() : await getClaimsUser();
  if (!user) redirect(loginPath);
  const actual = roleOf(user);
  if (actual !== role) redirect(actual ? ROLE_HOME[actual] : loginPath);
  return user;
}
