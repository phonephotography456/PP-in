/**
 * Environment checks. Messages name variables only, never values. Used at server start (src/instrumentation.ts) and,
 * for the secret-exposure rule, at build time (next.config.ts), because NEXT_PUBLIC_ values are baked into the bundle.
 */
type Env = Record<string, string | undefined>;

const R2 = ["R2_ACCOUNT_ID", "R2_ACCESS_KEY_ID", "R2_SECRET_ACCESS_KEY", "R2_BUCKET", "R2_PUBLIC_URL"];

/** A server-only secret that would reach the browser. */
export function exposedSecrets(env: Env) {
  const bad = Object.keys(env).filter((k) => /^NEXT_PUBLIC_.*(SERVICE_ROLE|SECRET|PASSWORD|PRIVATE|SMTP|DATABASE)/.test(k) && env[k]);
  const key = env.NEXT_PUBLIC_SUPABASE_ANON_KEY ?? "";
  let role = "";
  try { role = JSON.parse(atob(key.split(".")[1].replace(/-/g, "+").replace(/_/g, "/"))).role; } catch { /* not a JWT */ }
  if (role === "service_role" || key.startsWith("sb_secret_")) bad.push("NEXT_PUBLIC_SUPABASE_ANON_KEY (holds a service key)");
  return bad;
}

export function checkEnv(env: Env) {
  const errors = exposedSecrets(env).map((k) => `${k} must not be public`);
  const warnings: string[] = [];
  for (const k of ["DATABASE_URL", "NEXT_PUBLIC_SUPABASE_URL", "NEXT_PUBLIC_SUPABASE_ANON_KEY"]) if (!env[k]) errors.push(`${k} is not set`);
  if (env.DATABASE_URL && !/^postgres(ql)?:\/\//.test(env.DATABASE_URL)) errors.push("DATABASE_URL is not a postgres:// URL");
  if (env.NEXT_PUBLIC_SUPABASE_URL && !URL.canParse(env.NEXT_PUBLIC_SUPABASE_URL)) errors.push("NEXT_PUBLIC_SUPABASE_URL is not a URL");

  const missing = R2.filter((k) => !env[k]);
  if (missing.length) warnings.push(`image uploads are disabled; not set: ${missing.join(", ")}`);
  if (!(Number(env.TRUSTED_PROXY_HOPS) > 0)) warnings.push("TRUSTED_PROXY_HOPS is not set: all visitors share one per-IP rate limit");
  return { errors, warnings };
}
