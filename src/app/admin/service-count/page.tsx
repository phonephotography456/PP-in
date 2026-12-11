import Link from "next/link";
import { DataTable, PageTitle } from "@/components/PanelUI";
import { CategoryBadge } from "@/components/VerifiedRating";
import { getServiceCounts } from "@/lib/admin-data";

export const metadata = { title: "Service count" };

const day = (d: Date) => d.toLocaleDateString("en-IN", { day: "numeric", month: "short", year: "numeric" });

export default async function ServiceCountPage() {
  const rows = await getServiceCounts();
  return (
    <>
      <PageTitle title="Service count" sub="Approved photographers. A service counts once it has a published package; the number in brackets is how many of Basic, Standard and Premium are published." />
      <DataTable head={["Photographer", "Category", "Services", "Filled", "Last updated", "Joined"]}>
        {rows.length === 0 && <tr><td colSpan={6} className="text-muted">No approved photographers yet.</td></tr>}
        {rows.map((p) => (
          <tr key={p.id}>
            <td className="font-semibold"><Link href={`/admin/photographers?view=${p.id}`} className="hover:text-brand">{p.name}</Link></td>
            <td><CategoryBadge category={p.category} /></td>
            <td>{p.services.length ? p.services.map((s) => `${s.service} (${s.n})`).join(", ") : <span className="text-muted">None published</span>}</td>
            <td className={`whitespace-nowrap ${p.limit !== null && p.services.length > p.limit ? "font-semibold text-danger-strong" : ""}`}>
              {p.services.length} / {p.limit ?? "No limit"}
            </td>
            <td className="whitespace-nowrap">{day(p.updated)}</td>
            <td className="whitespace-nowrap">{day(p.joined)}</td>
          </tr>
        ))}
      </DataTable>
    </>
  );
}
