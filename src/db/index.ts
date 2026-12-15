import { drizzle } from "drizzle-orm/postgres-js";
import postgres from "postgres";

const connectionString = process.env.DATABASE_URL!;

if (!connectionString) {
  throw new Error("DATABASE_URL environment variable is not set");
}

// Serverless: one small pool per function instance, in front of Supabase's transaction pooler (port 6543), which
// multiplexes many client connections onto few Postgres connections. max 1 serialised every query of every concurrent
// request on the instance (a page whose sections load in parallel waited for each in turn); 5 lets them overlap while
// staying far below the pooler limit even with many warm instances. Idle connections close after 20 s so frozen or
// scaled-down instances do not hold pooler slots. prepare: false is required by the transaction pooler.
export const client = postgres(connectionString, {
  prepare: false,
  max: 5,
  idle_timeout: 20,
  connect_timeout: 10,
});

export const db = drizzle(client);

export type DB = typeof db;