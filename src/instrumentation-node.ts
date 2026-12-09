import { checkEnv } from "@/lib/env";
import { log } from "@/lib/log";

/** Node-only start-up check (see instrumentation.ts). A production server with unusable configuration exits. */
export function validateEnv() {
  const { errors, warnings } = checkEnv({
    ...process.env,
    // Written out so the build inlines them: these are the values the application code actually uses.
    NEXT_PUBLIC_SUPABASE_URL: process.env.NEXT_PUBLIC_SUPABASE_URL,
    NEXT_PUBLIC_SUPABASE_ANON_KEY: process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY,
    R2_PUBLIC_URL: process.env.R2_PUBLIC_URL,
  });
  for (const problem of warnings) log.warn("config", { problem });
  for (const problem of errors) log.error("config", undefined, { problem });
  if (errors.length && process.env.NODE_ENV === "production") process.exit(1);
}
