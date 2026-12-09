import { sql } from "drizzle-orm";
import { deadline } from "@/lib/deadline";
import { db } from "./index";

type Tx = Parameters<Parameters<typeof db.transaction>[0]>[0];

/**
 * Read-only transaction as the Supabase `anon` role, so the public RLS policies decide what a visitor can see
 * (approved photographers, published packages, approved portfolio images, active master data).
 * Same pattern as withUser: the DB connection never reads public pages with elevated rights.
 */
export function withAnon<T>(fn: (tx: Tx) => Promise<T>) {
  // Read only, so giving up early can never leave a half-reported write behind.
  return deadline(db.transaction(
    async (tx) => {
      // One round trip. set_config('role', …, true) is the same as SET LOCAL ROLE.
      await tx.execute(sql`select set_config('request.jwt.claims', '', true), set_config('role', 'anon', true)`);
      return fn(tx);
    },
    { accessMode: "read only" },
  ), 8000, "public query");
}
