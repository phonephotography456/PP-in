import { Field } from "@/components/PanelUI";
import { InclusionsField } from "@/components/InclusionsField";
import { NewPackageForm } from "@/components/NewPackageForm";
import { PanelForm } from "@/components/PanelForm";
import { Photo } from "@/components/Photo";
import type { getServicesData } from "@/lib/photographer";
import { savePackage } from "@/app/photographer/(panel)/actions";

type Data = Awaited<ReturnType<typeof getServicesData>>;
type Pkg = Data["packages"][number];

/** Create (no pkg) or edit one package. Shared by Services & Packages and the setup wizard (step 5). */
export type Svc = Data["mine"][number];
const EXTRA_FIELDS = [
  ["travelStayIncluded", "Travel & Stay", "travelStay"],
  ["locationIncluded", "Location", "location"],
  ["makeupIncluded", "Makeup", "makeup"],
  ["costumeIncluded", "Costume", "costume"],
] as const;
const triValue = (v: boolean | null) => (v === null ? "" : v ? "yes" : "no");

/** pkg = edit it; from = create a copy of this published package (prefilled; the server copies its banner). */
export function PackageForm({ svc, level, pkg, from }: { svc: Svc; level: string; pkg?: Pkg; from?: Pkg }) {
  const serviceId = svc.id;
  const extras = EXTRA_FIELDS.filter(([, , on]) => svc[on]);
  const src = pkg ?? from;
  const fields = (
    <>
      <input type="hidden" name="serviceId" value={serviceId} />
      <input type="hidden" name="level" value={level} />
      {pkg && <input type="hidden" name="id" value={pkg.id} />}
      {from && <input type="hidden" name="copyFrom" value={from.id} />}
      {from && <p className="border border-line bg-surface px-3 py-2 text-sm">Copied from {from.name}. Change both prices before saving.</p>}
      <div className="grid grid-cols-2 gap-3">
        <Field label="Base price (₹)"><input name="basePrice" required inputMode="decimal" placeholder="Min 1999" className="input" defaultValue={src ? Number(src.basePrice) : undefined} /></Field>
        <Field label="Offer price (₹)"><input name="offerPrice" required inputMode="decimal" placeholder="Less than base" className="input" defaultValue={src ? Number(src.offerPrice) : undefined} /></Field>
      </div>
      <Field label="What's included" required name="inclusions"><InclusionsField defaultValue={src?.inclusions ?? ""} /></Field>
      {extras.length > 0 && (
        <div>
          <p className="label">Also covered</p>
          <div className="grid grid-cols-2 gap-3">
            {extras.map(([name, label]) => (
              <Field key={name} label={label}>
                <select name={name} className="input" defaultValue={src ? triValue(src[name]) : ""}>
                  <option value="">Not mentioned</option>
                  <option value="yes">Included</option>
                  <option value="no">Not included</option>
                </select>
              </Field>
            ))}
          </div>
        </div>
      )}
      <Field label="Description"><textarea name="detailedDescription" maxLength={8000} className="input min-h-24" defaultValue={src?.detailedDescription ?? ""} /></Field>
      {from?.images[0] && (
        <div>
          <p className="label">Banner image (copied)</p>
          <div className="aspect-[16/9] w-full max-w-xs overflow-hidden border border-line bg-surface">
            <Photo src={from.images[0].imageUrl} alt={`${from.name} banner`} className="h-full w-full" sizes="320px" />
          </div>
        </div>
      )}
    </>
  );
  if (from) return <PanelForm action={savePackage} submit="Copy and send for review" className="grid gap-3">{fields}</PanelForm>;
  return pkg
    ? <PanelForm action={savePackage} submit="Save package" className="grid gap-3">{fields}</PanelForm>
    : <NewPackageForm action={savePackage}>{fields}</NewPackageForm>;
}
