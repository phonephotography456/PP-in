import Image from "next/image";
import Link from "next/link";
import { Act } from "@/components/AdminForm";
import { CopyPackage } from "@/components/CopyPackage";
import { Modal } from "@/components/Modal";
import { PackageForm } from "@/components/PackageForm";
import { PanelForm } from "@/components/PanelForm";
import { Field, RequiredMark } from "@/components/PanelUI";
import { CategoryBadge } from "@/components/VerifiedRating";
import { PanelPrice } from "@/components/PanelPrice";
import { Photo } from "@/components/Photo";
import { StatusBadge } from "@/components/StatusBadge";
import { ImageUpload } from "@/components/ImageUpload";
import { LEVELS, MAX_PACKAGE_IMAGES, MIN_PACKAGE_IMAGES, type getServicesData } from "@/lib/photographer";
import { addService, deletePackage, deletePackageImage, movePackage, removeService, setPackageVisible, setServiceVisible } from "@/app/photographer/(panel)/actions";
import { setPackageStatus } from "@/app/admin/actions";

type Data = Awaited<ReturnType<typeof getServicesData>>;
type Pkg = Data["packages"][number];

const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

type Svc = Data["mine"][number];

function PackageImages({ pkg }: { pkg: Pkg }) {
  const n = pkg.images.length;
  return (
    <div className="mb-5 border-b border-line pb-5">
      <p className="label">Banner image<RequiredMark /></p>
      <div className="grid grid-cols-3 gap-2">
        {pkg.images.map((img, i) => (
          <div key={img.id} className={`relative aspect-square overflow-hidden bg-surface ${i === 0 ? "ring-2 ring-ink" : ""}`}>
            <Image src={img.imageUrl} alt={img.altText ?? pkg.name} fill unoptimized className="object-cover" />
            {i === 0 && <span className="absolute left-1 top-1 bg-ink px-1.5 py-0.5 text-[11px] font-bold text-canvas">Banner</span>}
            {/* A live package must keep a banner (DB rule), so it has Replace only, no Remove. */}
            {pkg.status !== "inactive" && pkg.status !== "published" && (
              <div className="absolute inset-x-0 bottom-0 bg-canvas/90 p-1">
                <Act action={deletePackageImage} fields={{ id: img.id }} label="Remove" variant="danger" confirm="Remove this image?" />
              </div>
            )}
          </div>
        ))}
      </div>
      {pkg.status !== "inactive" && (n > 0
        ? <ImageUpload kind="package" targetId={pkg.id} single replace label="Replace banner image" />
        : <ImageUpload kind="package" targetId={pkg.id} remaining={Math.max(0, MAX_PACKAGE_IMAGES - n)} single label="Upload banner image" />)}
    </div>
  );
}

function Tier({ svc, level, pkg, published, admin }: { svc: Svc; level: string; pkg?: Pkg; published: Pkg[]; admin: boolean }) {
  if (!pkg) {
    return (
      <div className="border border-dashed border-line p-4">
        <p className="font-semibold">{cap(level)}</p>
        <p className="mt-1 text-sm text-muted">Not added yet. Optional.</p>
        <div className="mt-3 flex flex-wrap gap-2">
          <Modal label="Add package" title={`${cap(level)} package`} subtitle={`${svc.name} · fill in the details for this package only`}><PackageForm svc={svc} level={level} /></Modal>
          {/* Copy: start from a published package of this service (banner included); both prices must be changed. */}
          {published.length > 0 && (
            <Modal label="Copy" title={`Copy into ${cap(level)} package`} subtitle={svc.name}>
              <CopyPackage sources={published.map((src) => ({ label: cap(src.level), form: <PackageForm svc={svc} level={level} from={src} /> }))} />
            </Modal>
          )}
        </div>
      </div>
    );
  }
  const locked = pkg.status === "inactive";
  return (
    <div className="overflow-hidden border border-line">
      {/* Banner on top, as on the public package card. */}
      {pkg.images[0]
        ? <Photo src={pkg.images[0].imageUrl} alt={`${pkg.name} banner`} className="aspect-[16/9] w-full" sizes="(min-width:768px) 33vw, 100vw" />
        : <div className="grid aspect-[16/9] place-items-center bg-surface text-xs text-muted">No banner image</div>}
      <div className="p-4">
      <div className="flex items-center justify-between">
        <span className="font-semibold">{cap(level)}</span>
        <StatusBadge status={pkg.status} />
      </div>
      <p className="mt-1 text-sm text-muted">{pkg.name} · <PanelPrice base={pkg.basePrice} offer={pkg.offerPrice} /></p>
      {pkg.status === "rejected" && <p className="mt-1 text-xs text-danger">Rejected by admin. Edit, then resubmit.</p>}
      {locked && <p className="mt-1 text-xs text-muted">Deactivated by an admin. Kept for history.</p>}
      {pkg.status === "paused" && <p className="mt-1 text-xs text-muted">Hidden from the website. Customers cannot see it until you show it again.</p>}
      {pkg.images.length < MIN_PACKAGE_IMAGES && <p className="mt-1 text-xs text-danger">Banner image missing. Open Edit to upload it.</p>}
      {!locked && (
        <div className="mt-3 flex flex-wrap items-start gap-2">
          {admin && (pkg.status === "draft" || pkg.status === "rejected" || pkg.status === "pending_review") && <Act action={setPackageStatus} fields={{ id: pkg.id, status: "published" }} label="Publish" variant="primary" />}
          {admin && pkg.status === "pending_review" && <Act action={setPackageStatus} fields={{ id: pkg.id, status: "rejected" }} label="Reject" variant="danger" />}
          {!admin && (pkg.status === "draft" || pkg.status === "rejected") && <Act action={movePackage} fields={{ id: pkg.id, move: "submit" }} label="Submit for review" variant="primary" />}
          {!admin && pkg.status === "pending_review" && <Act action={movePackage} fields={{ id: pkg.id, move: "withdraw" }} label="Withdraw" />}
          {pkg.status === "published" && <Act action={setPackageVisible} fields={{ id: pkg.id, show: "no" }} label="Hide from website" confirm="Hide this package from the public website? You can show it again any time." />}
          {pkg.status === "paused" && <Act action={setPackageVisible} fields={{ id: pkg.id, show: "yes" }} label="Show on website" variant="primary" />}
          <Act action={deletePackage} fields={{ id: pkg.id }} label="Delete" variant="danger" confirm={`Delete your ${cap(level)} package for ${svc.name}?\n\nThis will also permanently delete its banner image. This cannot be undone. Packages with customer reviews cannot be deleted.`} />
        </div>
      )}
      {!locked && <div className="mt-3"><Modal label="Edit" title={`Edit ${cap(level)} package`} subtitle={svc.name}><PackageImages pkg={pkg} /><PackageForm svc={svc} level={level} pkg={pkg} /></Modal></div>}
      </div>
    </div>
  );
}

/**
 * Services & Packages editor for one photographer. The photographer's own page uses it; so does an admin acting for a
 * photographer (admin: Publish / Reject instead of Submit for review, portfolio links into the admin Portfolio tab).
 */
export function ServicesManager({ data, admin }: { data: Data; admin?: { portfolioHref: (slug: string) => string } }) {
  const { mine, addable, packages, portfolioFilled, tier } = data;
  const over = tier?.maxServices != null && mine.length >= tier.maxServices;
  return (
    <>
      {tier && (
        <p className="mb-6 flex flex-wrap items-center gap-2 text-sm">
          {admin ? "Category:" : "Your category:"} <CategoryBadge category={tier.category} />
          {tier.maxServices !== null && <span className="text-muted">Up to {tier.maxServices} service{tier.maxServices !== 1 && "s"} show on the website{mine.length > tier.maxServices && " (the ones you added first)"}.</span>}
          {/* Admins may add services past the limit (the database lets only admins do it); extra ones stay off the website. */}
          {admin && over && <span className="font-semibold text-danger-strong">Limit reached: a service added now will not show on the website until the category allows more.</span>}
        </p>
      )}

      {addable.length > 0 && (
        <PanelForm action={addService} submit="Add service" className="card mb-6 flex flex-wrap items-end gap-3 p-4">
          <Field label="Add a service">
            <select name="serviceId" required className="input" defaultValue="">
              <option value="" disabled>Choose a service</option>
              {addable.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
            </select>
          </Field>
        </PanelForm>
      )}

      <div className="space-y-6">
        {mine.map((s) => {
          const list = packages.filter((k) => k.serviceId === s.id);
          return (
            <section key={s.id} className="card p-5 sm:p-6">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h2 className="text-lg font-bold">{s.name} {s.status === "inactive" && <span className="text-xs font-normal text-muted">(no longer offered; existing packages kept)</span>}</h2>
                <div className="flex flex-wrap items-center gap-2">
                  {list.some((k) => k.status === "published") && <Act action={setServiceVisible} fields={{ serviceId: s.id, show: "no" }} label="Pause service" confirm={`Hide all live ${s.name} packages from the public website? You can resume any time.`} />}
                  {!list.some((k) => k.status === "published") && list.some((k) => k.status === "paused") && <Act action={setServiceVisible} fields={{ serviceId: s.id, show: "yes" }} label="Resume service" variant="primary" />}
                  {list.length === 0 && <Act action={removeService} fields={{ serviceId: s.id }} label="Remove service" variant="danger" confirm="Remove this service?" />}
                </div>
              </div>
              <div className="mt-4 grid gap-4 md:grid-cols-3">
                {LEVELS.map((level) => {
                  const pkg = list.find((k) => k.level === level);
                  // Deactivated services keep existing packages but take no new ones.
                  return s.status === "inactive" && !pkg
                    ? <div key={level} className="border border-dashed border-line p-4 text-sm text-muted">{cap(level)} unavailable</div>
                    : <Tier key={level} svc={s} level={level} pkg={pkg} published={list.filter((k) => k.status === "published" && k.images.length > 0)} admin={!!admin} />;
                })}
              </div>
              {/* Same rule as My Portfolio: a service gets its portfolio once it has a package that is not deactivated. */}
              {list.some((k) => k.status !== "inactive") && (
                <Link href={admin ? admin.portfolioHref(s.slug) : `/photographer/portfolio#${s.slug}`} className="btn-outline btn-sm mt-4">
                  {portfolioFilled.includes(s.slug) ? "Edit portfolio" : "Add portfolio"}
                </Link>
              )}
            </section>
          );
        })}
        {!mine.length && <p className="card p-6 text-sm text-muted">Add a service above to start creating packages.</p>}
      </div>
    </>
  );
}
