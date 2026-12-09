import { connection } from "next/server";

/** Liveness: the process answers. No dependencies, so a database outage does not restart healthy containers. */
export async function GET() {
  await connection();
  return Response.json({ status: "ok" }, { headers: { "Cache-Control": "no-store" } });
}
