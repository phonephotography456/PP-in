import { getUser, roleOf } from "@/lib/auth";
import { buildTemplate } from "@/lib/bulk-import";

/** GET → the sample Excel workbook for the photographer bulk import (example rows + Lists sheet), with the current states, cities and services on its Lists sheet. Admin only. */
export async function GET() {
  const user = await getUser();
  if (!user || roleOf(user) !== "admin") return Response.json({ error: "Admins only." }, { status: 403, headers: { "Cache-Control": "no-store" } });
  return new Response(new Uint8Array(await buildTemplate(user.id)), {
    headers: {
      "Content-Type": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
      "Content-Disposition": 'attachment; filename="photographer-import-sample.xlsx"',
      "Cache-Control": "no-store",
    },
  });
}
