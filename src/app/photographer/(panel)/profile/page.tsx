import { Act } from "@/components/AdminForm";
import { ImageUpload } from "@/components/ImageUpload";
import { FieldError, PanelForm } from "@/components/PanelForm";
import { Field, PageTitle } from "@/components/PanelUI";
import { Photo } from "@/components/Photo";
import { MAX_SMARTPHONES, getProfileData } from "@/lib/photographer";
import { CheckboxLimit } from "@/components/CheckboxLimit";
import { INSTAGRAM_INPUT, PHONE_INPUT } from "@/lib/validate";
import { removeProfileImage, saveProfile } from "../actions";

export const metadata = { title: "My Profile" };

export default async function ProfilePage() {
  const { p, states, cities, models, selected } = await getProfileData();
  // Active models, plus inactive ones the photographer already has (shown locked so history stays visible).
  const visible = models.filter((m) => (m.status === "active" && m.brandStatus === "active") || selected.has(m.id));
  const brands = [...new Map(visible.map((m) => [m.brandId, m.brand])).entries()];

  return (
    <>
      <PageTitle title="My Profile" sub="This information appears on your public page once your account is approved." />

      <section className="card mb-6 p-6">
        <h2 className="font-bold">Images</h2>
        <p className="mt-1 text-xs text-muted">Images are saved as soon as they upload. Uploading a new one replaces the current image.</p>
        <div className="mt-4 grid gap-4 sm:grid-cols-3">
          {([["Profile photo", "photo", "profile_photo", p.profilePhotoUrl], ["Logo (optional)", "logo", "logo", p.logoUrl], ["Banner", "banner", "banner", p.bannerUrl]] as const).map(([label, slot, kind, url]) => (
            <div key={slot}>
              <p className="label">{label}</p>
              <div className={`grid place-items-center overflow-hidden border border-dashed border-line bg-surface text-xs text-muted ${slot === "banner" ? "aspect-[3/1]" : "aspect-square"}`}>
                {url ? <Photo src={url} alt={label} className="h-full w-full" sizes={slot === "banner" ? "(min-width:768px) 50vw, 100vw" : "240px"} /> : "No image"}
              </div>
              <div className="flex flex-wrap items-start gap-2">
                <ImageUpload kind={kind} single label={url ? "Replace" : "Upload"} />
                {url && <div className="mt-2"><Act action={removeProfileImage} fields={{ slot }} label="Remove" variant="danger" confirm={`Remove your ${label.toLowerCase()}?`} /></div>}
              </div>
            </div>
          ))}
        </div>
      </section>

      <PanelForm action={saveProfile} submit="Save changes" className="space-y-6">
        <section className="card grid gap-4 p-6 sm:grid-cols-2">
          <h2 className="font-bold sm:col-span-2">Contact</h2>
          <Field label="Name"><input name="businessName" required maxLength={150} className="input" defaultValue={p.businessName} /></Field>
          <Field label="Contact email"><input name="email" type="email" className="input" defaultValue={p.email ?? ""} /></Field>
          <Field label="Phone"><input name="phone" {...PHONE_INPUT} className="input" defaultValue={p.phone ?? ""} /></Field>
          <Field label="WhatsApp"><input name="whatsapp" {...PHONE_INPUT} className="input" defaultValue={p.whatsapp ?? ""} /></Field>
          {/* Location is set during setup; afterwards only an admin can change it (also enforced in the database). */}
          <div className="sm:col-span-2">
            <p className="label">State / City</p>
            <p className="text-sm">{[cities.find((c) => c.id === p.cityId)?.name, states.find((s) => s.id === p.stateId)?.name].filter(Boolean).join(", ") || "—"}</p>
            <p className="mt-1 text-xs text-muted">To change your location, contact us.</p>
          </div>
          <Field label="About" className="sm:col-span-2"><textarea name="about" maxLength={4000} className="input min-h-28" defaultValue={p.about ?? ""} /></Field>
        </section>

        <section className="card p-6">
          <h2 className="font-bold">Smartphones used <span className="text-sm font-normal text-muted">(up to {MAX_SMARTPHONES})</span></h2>
          <CheckboxLimit name="modelId" max={MAX_SMARTPHONES} className="mt-4 grid gap-5 sm:grid-cols-2 lg:grid-cols-3">
            {brands.map(([brandId, brand]) => (
              <fieldset key={brandId}>
                <legend className="label">{brand}</legend>
                {visible.filter((m) => m.brandId === brandId).map((m) => {
                  const locked = m.status !== "active" || m.brandStatus !== "active";
                  return (
                    <label key={m.id} className="flex items-center gap-2 py-1 text-sm">
                      {/* Inactive models are kept as-is (disabled boxes are not submitted, and the action never removes them). */}
                      <input type="checkbox" name="modelId" value={m.id} defaultChecked={selected.has(m.id)} disabled={locked} className="accent-brand" />
                      {m.name}{locked && <span className="text-xs text-muted">(no longer offered)</span>}
                    </label>
                  );
                })}
              </fieldset>
            ))}
            {!brands.length && <p className="text-sm text-muted">No smartphone models are available yet.</p>}
          </CheckboxLimit>
          <FieldError name="modelId" />
        </section>

        <section className="card grid gap-4 p-6 sm:grid-cols-3">
          <h2 className="font-bold sm:col-span-3">Social links</h2>
          <Field label="Instagram"><input name="instagramUrl" {...INSTAGRAM_INPUT} required className="input" defaultValue={p.instagramUrl ?? ""} /></Field>
          <Field label="YouTube"><input name="youtubeUrl" className="input" placeholder="https://youtube.com/…" defaultValue={p.youtubeUrl ?? ""} /></Field>
          <Field label="Website"><input name="websiteUrl" className="input" placeholder="https://…" defaultValue={p.websiteUrl ?? ""} /></Field>
        </section>
      </PanelForm>
    </>
  );
}
