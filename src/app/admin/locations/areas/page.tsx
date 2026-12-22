import Link from "next/link";
import { notFound } from "next/navigation";
import { Act, AdminForm, Disclose } from "@/components/AdminForm";
import { Field, PageTitle } from "@/components/PanelUI";
import { AREA_PAGE, getCityAreas, isUuid } from "@/lib/admin-data";
import { addArea, deleteArea, saveArea } from "../../actions";

export const metadata = { title: "Areas" };

/** Areas (localities) of one city: rename, delete or add. Areas have no pages of their own, so no redirect is needed. */
export default async function Areas({ searchParams }: { searchParams: Promise<{ city?: string; q?: string }> }) {
  const { city: cityId, q } = await searchParams;
  if (!isUuid(cityId)) notFound();
  const data = await getCityAreas(cityId, q);
  if (!data) notFound();
  const { city, rows, total } = data;
  return (
    <>
      <PageTitle title={`Areas in ${city.name}, ${city.stateName}`} sub="Photographers pick their area from this list. Renaming or deleting an area changes it everywhere at once; a deleted area is cleared from the photographers who chose it." />
      <p className="mb-4 text-sm"><Link href="/admin/locations" className="font-semibold underline">← All locations</Link></p>
      <form className="mb-4 flex flex-wrap items-end gap-2">
        <input type="hidden" name="city" value={city.id} />
        <Field label="Search by name or pincode"><input name="q" defaultValue={q} maxLength={80} className="input" /></Field>
        <button type="submit" className="btn-outline">Search</button>
      </form>
      <Disclose label="Add area" className="mb-6">
        <AdminForm action={addArea} submit="Add area" className="grid gap-3 sm:grid-cols-[1fr_140px_auto] sm:items-end">
          <input type="hidden" name="cityId" value={city.id} />
          <Field label="Area name"><input name="name" required maxLength={120} className="input" /></Field>
          <Field label="Pincode (optional)"><input name="pincode" inputMode="numeric" pattern="\d{6}" maxLength={6} className="input" /></Field>
        </AdminForm>
      </Disclose>
      <p className="mb-2 text-sm text-muted">{total} {total === 1 ? "area" : "areas"}{total > rows.length ? ` · showing the first ${AREA_PAGE}, search to narrow down` : ""}</p>
      <ul className="card divide-y divide-line">
        {rows.length === 0 && <li className="p-4 text-sm text-muted">No areas.</li>}
        {rows.map((a) => (
          <li key={a.id} className="flex flex-wrap items-start justify-between gap-3 p-4 text-sm">
            <span className="font-semibold">{a.name}{a.pincode ? <span className="ml-2 font-normal text-muted">{a.pincode}</span> : null}{a.uses > 0 ? <span className="ml-2 font-normal text-muted">· {a.uses} photographer{a.uses === 1 ? "" : "s"}</span> : null}</span>
            <div className="flex flex-wrap items-start gap-2">
              <Disclose label="Edit">
                <AdminForm action={saveArea} submit="Save" className="grid gap-3 sm:grid-cols-[1fr_140px_auto] sm:items-end">
                  <input type="hidden" name="id" value={a.id} />
                  <Field label="Name"><input name="name" required maxLength={120} defaultValue={a.name} className="input" /></Field>
                  <Field label="Pincode"><input name="pincode" inputMode="numeric" pattern="\d{6}" maxLength={6} defaultValue={a.pincode ?? ""} className="input" /></Field>
                </AdminForm>
              </Disclose>
              <Act action={deleteArea} fields={{ id: a.id }} label="Delete" variant="danger" confirm={a.uses ? `${a.uses} photographer(s) chose this area; it will be cleared for them. Delete?` : "Delete this area?"} />
            </div>
          </li>
        ))}
      </ul>
    </>
  );
}
