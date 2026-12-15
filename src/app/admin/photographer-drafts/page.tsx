import Link from "next/link";
import { Act } from "@/components/AdminForm";
import { BulkImportForm } from "@/components/BulkImportForm";
import { Pager } from "@/components/Pager";
import { DataTable, PageTitle } from "@/components/PanelUI";
import { getDraftPhotographers, pageOf } from "@/lib/admin-data";
import { publishDraft } from "../photographers/import-actions";

export const metadata = { title: "Photographer Drafts" };
/** The bulk import runs from this page: up to a minute on hosts that honour it (the import stops starting new photographers after 40 s). */
export const maxDuration = 60;

const first = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v);

export default async function PhotographerDrafts({ searchParams }: PageProps<"/admin/photographer-drafts">) {
  const sp = await searchParams;
  const page = pageOf(first(sp.page));
  const { rows, hasNext } = await getDraftPhotographers(page);
  return (
    <>
      <PageTitle title="Photographer Drafts" sub="Imported photographers stay here, hidden from the website, until you publish them. Published photographers move to Photographers." />
      <BulkImportForm />
      <DataTable head={["Photographer", "Location", "Services", "Packages", "Imported", "Actions"]}>
        {rows.length === 0 && <tr><td colSpan={6} className="text-muted">No drafts. Import an Excel file to add some.</td></tr>}
        {rows.map((d) => (
          <tr key={d.id}>
            <td className="font-semibold">
              <Link href={`/admin/photographers?view=${d.id}`} className="underline">{d.name}</Link>
              <div className="text-xs font-normal text-muted">{d.email}{d.phone ? ` · ${d.phone}` : ""}</div>
            </td>
            <td className="text-muted">{[d.city, d.state].filter(Boolean).join(", ") || "—"}</td>
            <td>{d.services}</td>
            <td>{d.packages}<div className="text-xs text-muted">{d.ready} with banner</div></td>
            <td className="text-muted">{d.createdAt.toLocaleDateString("en-IN", { timeZone: "Asia/Kolkata", day: "numeric", month: "short", year: "numeric" })}</td>
            <td>
              <Act action={publishDraft} fields={{ id: d.id }} label="Publish" variant="primary" confirm="Publish this photographer? It goes live with its packages that have a banner image." />
            </td>
          </tr>
        ))}
      </DataTable>
      <Pager path="/admin/photographer-drafts" sp={sp} page={page} hasNext={hasNext} />
    </>
  );
}
