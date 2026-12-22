import Link from "next/link";
import type { ReactNode } from "react";
import { redirect } from "next/navigation";
import { Act } from "@/components/AdminForm";
import { ImageUpload } from "@/components/ImageUpload";
import { PackageForm } from "@/components/PackageForm";
import { FieldError, PanelForm } from "@/components/PanelForm";
import { PanelPrice } from "@/components/PanelPrice";
import { Field, RequiredMark } from "@/components/PanelUI";
import { Photo } from "@/components/Photo";
import { PhotographerLocation } from "@/components/StateCity";
import { LEVELS, MAX_SMARTPHONES, actingTarget, getProfileData, getServicesData } from "@/lib/photographer";
import { CheckboxLimit } from "@/components/CheckboxLimit";
import { INSTAGRAM_INPUT, PHONE_INPUT } from "@/lib/validate";
import { addService, finishSetup, removeService, saveSetupAbout, saveSetupBasics, saveSetupSocial } from "../(panel)/actions";

const STEPS = ["Basic details", "Photos", "About you", "Social links", "First package"];
const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);
const SUBMIT = "btn-primary w-full py-3 sm:w-auto sm:px-8";

type Profile = Awaited<ReturnType<typeof getProfileData>>;
type Services = Awaited<ReturnType<typeof getServicesData>>;

/** Journey bar: finished steps show a tick and can be revisited; the current one is filled black. */
function Stepper({ step, done }: { step: number; done: boolean[] }) {
  return (
    <ol className="mb-8 grid grid-cols-5 gap-2">
      {STEPS.map((label, i) => {
        const n = i + 1;
        const current = n === step;
        const dot = (
          <span className={`grid h-9 w-9 place-items-center rounded-full border-2 text-sm font-bold ${current ? "border-ink bg-ink text-on-brand" : done[i] ? "border-ink bg-canvas text-ink" : "border-line bg-canvas text-muted"}`}>
            {done[i] && !current ? "✓" : n}
          </span>
        );
        return (
          <li key={label} className="relative flex flex-col items-center text-center">
            {i > 0 && <span aria-hidden className={`absolute right-1/2 top-[17px] h-0.5 w-full ${done[i - 1] ? "bg-ink" : "bg-line"}`} />}
            <span className="relative">{done[i] && !current ? <Link href={`?step=${n}`} aria-label={`Back to ${label}`}>{dot}</Link> : dot}</span>
            <span className={`mt-2 hidden text-xs font-semibold sm:block ${current ? "text-ink" : "text-muted"}`}>{label}</span>
          </li>
        );
      })}
    </ol>
  );
}

function Card({ title, sub, children }: { title: string; sub: string; children: ReactNode }) {
  return (
    <section className="card p-6 sm:p-8">
      <h1 className="text-2xl font-extrabold tracking-tight">{title}</h1>
      <p className="mt-1 text-sm text-muted">{sub}</p>
      <div className="mt-6">{children}</div>
    </section>
  );
}

export default async function SetupPage({ searchParams }: PageProps<"/photographer/setup">) {
  const sp = await searchParams;
  // Each step shows different data, so load only that step's lookup lists. The step comes from ?step= (every
  // "Save and continue" redirect sets it); with none (first visit) or a step that gets clamped below, load all.
  const asked = Number(sp.step) || 0;
  const load = (n: number) => Promise.all([
    getProfileData({ locations: !n || n === 1, models: !n || n === 3 }),
    !n || n === 5 ? getServicesData() : null,
  ]);
  let [{ p, areaName, states, cities, models, selected }, services] = await load(asked);
  if (p.onboardingCompleted) redirect((await actingTarget()) ? `/admin/photographers?view=${p.id}` : "/photographer/dashboard");

  const s1 = !!(p.businessName && p.phone && p.whatsapp && p.stateId && (p.cityId || p.otherCity));
  const s2 = !!(p.profilePhotoUrl && p.bannerUrl);
  const s3 = !!(p.about?.trim() && selected.size > 0);
  const s4 = !!p.instagramUrl;
  const firstOpen = !s1 ? 1 : !s2 ? 2 : !s3 ? 3 : !s4 ? 4 : 5;
  // Steps can be revisited, never skipped past an unfinished required one.
  const step = Math.min(Math.max(asked || firstOpen, 1), firstOpen);
  if (asked && asked !== step) [{ p, areaName, states, cities, models, selected }, services] = await load(0); // step was clamped: fetch what it needs
  const level = typeof sp.level === "string" ? sp.level : "";

  return (
    <>
      <p className="mb-3 text-center text-sm font-semibold text-muted">Step {step} of 5 · Set up your photographer profile</p>
      <Stepper step={step} done={[s1, s2, s3, s4, false]} />
      {step === 1 && <StepBasics p={p} areaName={areaName} states={states} cities={cities} />}
      {step === 2 && <StepPhotos p={p} />}
      {step === 3 && <StepAbout p={p} models={models} selected={selected} />}
      {step === 4 && <StepSocial p={p} />}
      {step === 5 && services && <StepPackage data={services} level={level} />}
    </>
  );
}

function StepBasics({ p, areaName, states, cities }: Pick<Profile, "p" | "areaName" | "states" | "cities">) {
  return (
    <Card title="Your basic details" sub="How customers find and contact you.">
      <PanelForm action={saveSetupBasics} submit="Save and continue" submitClass={SUBMIT} className="grid gap-4 sm:grid-cols-2">
        <Field label="Business or display name" className="sm:col-span-2">
          <input name="businessName" required maxLength={150} className="input" placeholder="e.g. Mumbai Moments"
            defaultValue={p.businessName === "New Photographer" ? "" : p.businessName} />
        </Field>
        <Field label="Phone"><input name="phone" {...PHONE_INPUT} required className="input" defaultValue={p.phone ?? ""} /></Field>
        <Field label="WhatsApp"><input name="whatsapp" {...PHONE_INPUT} required className="input" defaultValue={p.whatsapp ?? ""} /></Field>
        <PhotographerLocation states={states} cities={cities} stateId={p.stateId} cityId={p.cityId} otherCity={p.otherCity} areaId={p.areaId} areaName={areaName} required />
      </PanelForm>
    </Card>
  );
}

function StepPhotos({ p }: Pick<Profile, "p">) {
  const slots = [
    ["Profile photo", "profile_photo", p.profilePhotoUrl, true],
    ["Banner", "banner", p.bannerUrl, true],
    ["Logo (optional)", "logo", p.logoUrl, false],
  ] as const;
  return (
    <Card title="Add your photos" sub="A clear profile photo and a banner make your page stand out. Images save as soon as they upload.">
      <div className="grid gap-5 sm:grid-cols-3">
        {slots.map(([label, kind, url, required]) => (
          <div key={kind}>
            <p className="label">{label}{required && <RequiredMark />}</p>
            <div className="grid aspect-square place-items-center overflow-hidden border border-dashed border-line bg-surface text-xs text-muted">
              {url ? <Photo src={url} alt={label} className="h-full w-full" sizes="240px" /> : "No image yet"}
            </div>
            <ImageUpload kind={kind} single label={url ? "Replace" : "Upload"} />
          </div>
        ))}
      </div>
      <div className="mt-8 flex flex-wrap items-center justify-between gap-3 border-t border-line pt-6">
        <Link href="?step=1" className="btn-outline">Back</Link>
        {p.profilePhotoUrl && p.bannerUrl
          ? <Link href="?step=3" className="btn-primary px-8">Continue</Link>
          : <span className="text-sm text-muted">Upload a profile photo and a banner to continue.</span>}
      </div>
    </Card>
  );
}

function StepAbout({ p, models, selected }: Pick<Profile, "p" | "models" | "selected">) {
  const visible = models.filter((m) => (m.status === "active" && m.brandStatus === "active") || selected.has(m.id));
  const brands = [...new Map(visible.map((m) => [m.brandId, m.brand])).entries()];
  return (
    <Card title="About you" sub="Tell customers your style and experience, and which phones you shoot with.">
      <PanelForm action={saveSetupAbout} submit="Save and continue" submitClass={SUBMIT} className="grid gap-6">
        <Field label="About">
          <textarea name="about" required maxLength={4000} className="input min-h-32" defaultValue={p.about ?? ""}
            placeholder="e.g. Candid wedding and event photographer in Pune with 5 years of experience…" />
        </Field>
        <div>
          <p className="label">Smartphones you use (pick 1 or {MAX_SMARTPHONES})<RequiredMark /></p>
          <CheckboxLimit name="modelId" max={MAX_SMARTPHONES} className="grid gap-5 sm:grid-cols-3">
            {brands.map(([brandId, brand]) => (
              <fieldset key={brandId}>
                <legend className="mb-1 text-xs font-semibold text-muted">{brand}</legend>
                {visible.filter((m) => m.brandId === brandId).map((m) => (
                  <label key={m.id} className="flex items-center gap-2 py-1 text-sm">
                    <input type="checkbox" name="modelId" value={m.id} defaultChecked={selected.has(m.id)} disabled={m.status !== "active" || m.brandStatus !== "active"} className="accent-brand" />
                    {m.name}
                  </label>
                ))}
              </fieldset>
            ))}
            {!brands.length && <p className="text-sm text-muted">No smartphone models are available yet.</p>}
          </CheckboxLimit>
          <FieldError name="modelId" />
        </div>
      </PanelForm>
      <Link href="?step=2" className="mt-4 inline-block text-sm text-muted underline underline-offset-4">Back</Link>
    </Card>
  );
}

function StepSocial({ p }: Pick<Profile, "p">) {
  return (
    <Card title="Social links" sub="Instagram is required.">
      <PanelForm action={saveSetupSocial} submit="Save and continue" submitClass={SUBMIT} className="grid gap-4">
        <Field label="Instagram"><input name="instagramUrl" {...INSTAGRAM_INPUT} required className="input" defaultValue={p.instagramUrl ?? ""} /></Field>
        <Field label="YouTube (optional)"><input name="youtubeUrl" type="url" className="input" placeholder="https://youtube.com/…" defaultValue={p.youtubeUrl ?? ""} /></Field>
        <Field label="Website (optional)"><input name="websiteUrl" type="url" className="input" placeholder="https://…" defaultValue={p.websiteUrl ?? ""} /></Field>
      </PanelForm>
      <Link href="?step=3" className="mt-4 inline-block text-sm text-muted underline underline-offset-4">Back</Link>
    </Card>
  );
}

function StepPackage({ data, level }: { data: Services; level: string }) {
  const { mine, addable, packages } = data;
  const svc = mine.find((s) => packages.some((k) => k.serviceId === s.id)) ?? mine[0];
  const pkg = svc && packages.find((k) => k.serviceId === svc.id);
  const lvl = (LEVELS as readonly string[]).includes(level) ? level : "basic";
  return (
    <Card title="Your first package" sub="Pick one service and add one package with your price. You can add more from the dashboard later.">
      {!svc && (
        <PanelForm action={addService} submit="Choose service" submitClass="btn-primary px-8" className="grid gap-4">
          <Field label="Service you offer">
            <select name="serviceId" required className="input" defaultValue="">
              <option value="" disabled>Choose a service</option>
              {addable.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
            </select>
          </Field>
        </PanelForm>
      )}

      {svc && !pkg && (
        <>
          <div className="mb-5 flex flex-wrap items-center justify-between gap-3 border border-line bg-surface px-4 py-3">
            <p className="text-sm">Service: <span className="font-semibold">{svc.name}</span></p>
            <Act action={removeService} fields={{ serviceId: svc.id }} label="Change service" />
          </div>
          <p className="label">Package level</p>
          <div className="mb-5 flex gap-2">
            {LEVELS.map((l) => (
              <Link key={l} href={`?step=5&level=${l}`}
                className={`btn btn-sm ${l === lvl ? "bg-ink text-on-brand" : "border border-line bg-canvas text-ink hover:border-ink"}`}>{cap(l)}</Link>
            ))}
          </div>
          <PackageForm key={lvl} svc={svc} level={lvl} />
        </>
      )}

      {svc && pkg && (
        <>
          <div className="flex flex-wrap items-center gap-4 border border-line p-4">
            <div className="relative h-20 w-32 shrink-0 overflow-hidden bg-surface">
              {pkg.images[0]
                ? <Photo src={pkg.images[0].imageUrl} alt={pkg.name} className="h-full w-full" sizes="128px" />
                : <span className="grid h-full place-items-center text-xs text-muted">No banner</span>}
            </div>
            <div className="min-w-0 flex-1">
              <p className="font-semibold">{svc.name} · {cap(pkg.level)}</p>
              <p className="text-sm text-muted"><PanelPrice base={pkg.basePrice} offer={pkg.offerPrice} /></p>
              {!pkg.images.length && <ImageUpload kind="package" targetId={pkg.id} single label="Upload banner image" />}
            </div>
          </div>
          <div className="mt-8 border-t border-line pt-6">
            <p className="mb-3 text-sm text-muted">Your package goes to our team for review. You can add more packages from the dashboard.</p>
            <Act action={finishSetup} fields={{}} label="Submit for review and go to dashboard" variant="primary" />
          </div>
        </>
      )}
      <Link href="?step=4" className="mt-4 inline-block text-sm text-muted underline underline-offset-4">Back</Link>
    </Card>
  );
}
