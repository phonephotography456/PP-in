import { Field } from "@/components/PanelUI";
import { InclusionsField } from "@/components/InclusionsField";
import { NewPackageForm } from "@/components/NewPackageForm";
import { PanelForm } from "@/components/PanelForm";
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

export function PackageForm({ svc, level, pkg }: { svc: Svc; level: string; pkg?: Pkg }) {
  const serviceId = svc.id;
  const extras = EXTRA_FIELDS.filter(([, , on]) => svc[on]);
  const fields = (
    <>
      <input type="hidden" name="serviceId" value={serviceId} />
      <input type="hidden" name="level" value={level} />
      {pkg && <input type="hidden" name="id" value={pkg.id} />}
      <div className="grid grid-cols-2 gap-3">
        <Field label="Base price (₹)"><input name="basePrice" required inputMode="decimal" placeholder="Min 1999" className="input" defaultValue={pkg ? Number(pkg.basePrice) : undefined} /></Field>
        <Field label="Offer price (₹)"><input name="offerPrice" required inputMode="decimal" placeholder="Less than base" className="input" defaultValue={pkg ? Number(pkg.offerPrice) : undefined} /></Field>
      </div>
      <Field label="What's included" required name="inclusions"><InclusionsField defaultValue={pkg?.inclusions ?? ""} /></Field>
      {extras.length > 0 && (
        <div>
          <p className="label">Also covered</p>
          <div className="grid grid-cols-2 gap-3">
            {extras.map(([name, label]) => (
              <Field key={name} label={label}>
                <select name={name} className="input" defaultValue={pkg ? triValue(pkg[name]) : ""}>
                  <option value="">Not mentioned</option>
                  <option value="yes">Included</option>
                  <option value="no">Not included</option>
                </select>
              </Field>
            ))}
          </div>
        </div>
      )}
      <Field label="Description"><textarea name="detailedDescription" maxLength={8000} className="input min-h-24" defaultValue={pkg?.detailedDescription ?? ""} /></Field>
    </>
  );
  return pkg
    ? <PanelForm action={savePackage} submit="Save package" className="grid gap-3">{fields}</PanelForm>
    : <NewPackageForm action={savePackage}>{fields}</NewPackageForm>;
}
