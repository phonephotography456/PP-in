import { sql } from "drizzle-orm";
import { deadline } from "@/lib/deadline";
import { db } from "./index";

// Production gives up after 8 s. In `next dev` the first hit of a page compiles it (10-15 s) and blocks the event loop, so
// the same timer would fire on a healthy database.
const PUBLIC_QUERY_MS = process.env.NODE_ENV === "production" ? 8000 : 60_000;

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
      // One round trip. set_config('role', …, true) is the same as SET LOCAL ROLE. statement_timeout makes Postgres cancel a
      // stuck query (deadline() above only stops waiting for it), so it cannot hold a pooled connection.
      await tx.execute(sql`select set_config('request.jwt.claims', '', true), set_config('role', 'anon', true), set_config('statement_timeout', '10000', true)`);
      return fn(tx);
    },
    { accessMode: "read only" },
  ), PUBLIC_QUERY_MS, "public query");
}
