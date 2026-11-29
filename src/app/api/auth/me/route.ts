import { eq } from "drizzle-orm";
import { photographers } from "@/db/schema";
import { withUser } from "@/db/with-user";
import { ROLE_HOME, roleOf } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";

const NO_STORE = { "Cache-Control": "private, no-store" };

/**
 * Who is signed in, for the site header (fetched by the browser so public pages stay cached).
 * needsName: a user who signed up with Google and has not yet told us what to call them.
 */
export async function GET() {
  const supabase = await createClient();
  const { data } = await supabase.auth.getUser();
  const user = data.user;
  if (!user) return Response.json({ account: null }, { headers: NO_STORE });

  const role = roleOf(user);
  const meta = user.user_metadata ?? {};
  let name = String(meta.full_name || meta.name || "").trim();
  if (role === "photographer") {
    const [p] = await withUser(user.id, (tx) =>
      tx.select({ name: photographers.businessName }).from(photographers).where(eq(photographers.userId, user.id)).limit(1));
    name = p?.name || name;
  }
  return Response.json({
    account: {
      name: (name || user.email?.split("@")[0] || "Account").slice(0, 60),
      role,
      home: role ? ROLE_HOME[role] : "/",
      avatar: typeof meta.avatar_url === "string" && meta.avatar_url.startsWith("https://") ? meta.avatar_url : null,
      needsName: role === "customer" && user.app_metadata?.provider === "google" && meta.name_confirmed !== true,
    },
  }, { headers: NO_STORE });
}
