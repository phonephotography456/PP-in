import { sql } from "drizzle-orm";
import { db } from "./index";

type Tx = Parameters<Parameters<typeof db.transaction>[0]>[0];

/**
 * Runs `fn` in a transaction as the Supabase `authenticated` role with the verified user's
 * JWT claims, so RLS policies and auth.uid() apply. Pass only a user id obtained from
 * supabase.auth.getUser() (verified), never from client input.
 */
export function withUser<T>(userId: string, fn: (tx: Tx) => Promise<T>) {
  return db.transaction(async (tx) => {
    // One round trip. set_config('role', …, true) is the same as SET LOCAL ROLE.
    await tx.execute(sql`select set_config('request.jwt.claims', ${JSON.stringify({ sub: userId, role: "authenticated" })}, true), set_config('role', 'authenticated', true), set_config('statement_timeout', '25000', true)`);
    return fn(tx);
  });
}
