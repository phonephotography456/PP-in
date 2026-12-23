import Link from "next/link";
import { Act, AdminForm, AdminImageField } from "@/components/AdminForm";
import { DataTable, Field, PageTitle } from "@/components/PanelUI";
import { PanelPrice } from "@/components/PanelPrice";
import { Photo } from "@/components/Photo";
import { StatusBadge } from "@/components/StatusBadge";
import { Pager } from "@/components/Pager";
import { PhotographerPicker } from "@/components/PhotographerPicker";
import { LinkTabs } from "@/components/Tabs";
import {
  PHOTOGRAPHER_SORTS, PHOTOGRAPHER_STATUSES, REVIEW_STATUSES, getPhotographerDetail, getPhotographerName, getPhotographers, getReviews,
  getServiceOptions, isUuid, pageOf, getPhotographerAnalytics, leadPeriod, LEAD_PERIODS, type LeadPeriod,
} from "@/lib/admin-data";
import { StateCity } from "@/components/StateCity";
import { PHONE_INPUT } from "@/lib/validate";
import { DELIVERABLES } from "@/lib/format";
import { DeleteAccount } from "@/components/DeleteAccount";
import { deletePhotographerAccount, setImageStatus, setPackageStatus, setPhotographerStatus, deleteReview, startEditAsAdmin, stopEditAsAdmin, updatePackage, updatePhotographer, updatePortfolioVideos } from "../actions";
import { PortfolioManager } from "@/components/PortfolioManager";
import { ServicesManager } from "@/components/ServicesManager";
import { actingTarget, getPortfolioData, getServicesData } from "@/lib/photographer";

export const metadata = { title: "Admin Photographers" };

type Params = Record<string, string | string[] | undefined>;
const first = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v);
const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);
/** Date and time in India time, e.g. "29 Nov 2026, 7:45 pm". */
const when = (d: Date | null, empty: string) =>
  d ? d.toLocaleString("en-IN", { timeZone: "Asia/Kolkata", day: "numeric", month: "short", year: "numeric", hour: "numeric", minute: "2-digit" }) : empty;

/** Inputs of the package edit form: [form field, label, key in the package row]. */
const EXTRA_INPUTS = [["travelStayIncluded", "Travel & stay", "travelStay"], ["locationIncluded", "Location", "location"], ["makeupIncluded", "Makeup", "makeup"], ["costumeIncluded", "Costume", "costume"]] as const;
const tri = (v: boolean | null) => (v === null ? "" : v ? "yes" : "no");
const EXTRAS = [["travelStay", "Travel & stay"], ["location", "Location"], ["makeup", "Makeup"], ["costume", "Costume"]] as const;
/** Only http(s) URLs become links; anything else prints as text (the values are photographer input). */
const link = (u: string | null) => !u ? "—" : /^https?:\/\//i.test(u) ? <a href={u} target="_blank" rel="noopener noreferrer" className="underline">{u}</a> : u;

function StatusActions({ id, status }: { id: string; status: string }) {
  const f = (s: string) => ({ id, status: s });
  return (
    <>
      {status !== "approved" && <Act action={setPhotographerStatus} fields={f("approved")} label={status === "pending" ? "Approve" : "Reactivate"} variant="primary" />}
      {status === "pending" && <Act action={setPhotographerStatus} fields={f("rejected")} label="Reject" variant="danger" confirm="Reject this photographer?" />}
      {status === "approved" && <Act action={setPhotographerStatus} fields={f("inactive")} label="Deactivate" confirm="Deactivate? Their profile and packages are hidden from the public site." />}
    </>
  );
}

type Review = Awaited<ReturnType<typeof getReviews>>["rows"][number];

function ReviewCard({ r }: { r: Review }) {
  return (
    <div className="card flex flex-col gap-3 p-5 sm:flex-row sm:items-start sm:justify-between">
      <div className="min-w-0">
        <p className="text-brand" aria-label={`${r.rating} out of 5`}>{"★".repeat(r.rating)}<span className="text-line">{"★".repeat(5 - r.rating)}</span></p>
        {r.title && <p className="mt-1 break-words text-sm font-semibold">{r.title}</p>}
        {r.text ? <p className="mt-1 whitespace-pre-line break-words text-sm">{r.text}</p> : <p className="mt-1 text-sm text-muted">No written review.</p>}
        {r.replyText && <p className="mt-2 whitespace-pre-line break-words border-l-2 border-line pl-3 text-sm"><span className="font-semibold">Photographer reply:</span> {r.replyText}</p>}
        <p className="mt-2 text-xs text-muted">By {r.reviewerName ?? "Customer"}{r.reviewerEmail && ` (${r.reviewerEmail})`} for {r.photographer} · {r.service}{r.level && ` · ${cap(r.level)} package`} · {r.submittedAt.toLocaleDateString("en-IN", { day: "numeric", month: "short", year: "numeric" })}</p>
      </div>
      <div className="flex shrink-0 flex-wrap items-start gap-2">
        <StatusBadge status={r.status} />
        <Act action={deleteReview} fields={{ id: r.id }} label="Delete" variant="danger" confirm="Delete this review permanently? This cannot be undone." />
      </div>
    </div>
  );
}

type AnalyticsData = Awaited<ReturnType<typeof getPhotographerAnalytics>>;
const Leads = ({ n }: { n: { whatsapp: number; call: number } }) => (
  <p className="mt-2 flex gap-4 text-sm"><span>WhatsApp: <b>{n.whatsapp}</b></span><span>Calls: <b>{n.call}</b></span></p>
);

/** Leads per service and package level (Call / WhatsApp confirmed in the contact notice), for the chosen period. */
function Analytics({ id, period, data }: { id: string; period: LeadPeriod; data: AnalyticsData }) {
  return (
    <>
      <form className="mb-5 flex flex-wrap items-center gap-3">
        <input type="hidden" name="view" value={id} />
        <input type="hidden" name="dtab" value="analytics" />
        <select name="period" defaultValue={period} aria-label="Lead period" className="input w-auto">
          {Object.entries(LEAD_PERIODS).map(([k, label]) => <option key={k} value={k}>{label}</option>)}
        </select>
        <button className="btn-outline btn-sm">Show</button>
        <span className="text-sm text-muted">Total: WhatsApp <b>{data.total.whatsapp}</b> · Calls <b>{data.total.call}</b></span>
      </form>
      <div className="space-y-6">
        {data.services.map((s) => (
          <div key={s.service}>
            <h3 className="font-bold">{s.service}</h3>
            <div className="mt-3 grid gap-4 md:grid-cols-3">
              {s.cards.map((c) => (
                <div key={c.level} className={`border p-4 ${c.pkg ? "border-line" : "border-dashed border-line"}`}>
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-semibold">{cap(c.level)}</span>
                    {c.pkg ? <StatusBadge status={c.pkg.status} /> : <span className="text-xs text-muted">Package deleted</span>}
                  </div>
                  {c.pkg && <p className="mt-1 text-sm text-muted"><PanelPrice base={c.pkg.basePrice} offer={c.pkg.offerPrice} /></p>}
                  <Leads n={c.leads} />
                </div>
              ))}
            </div>
          </div>
        ))}
        {data.services.length === 0 && <p className="text-sm text-muted">No packages yet.</p>}
        <div className="border border-dashed border-line p-4">
          <p className="font-semibold">General (profile page / listing cards)</p>
          <p className="text-xs text-muted">Contacts not made from a package card.</p>
          <Leads n={data.general} />
        </div>
      </div>
    </>
  );
}

/** Packages / Portfolio tabs: switch "Edit as admin" on (photographer's editors appear) or off. */
function EditAsAdmin({ id, tab, editing }: { id: string; tab: "packages" | "portfolio"; editing: boolean }) {
  return editing ? (
    <div className="mb-6 flex flex-wrap items-center justify-between gap-3 border border-ink bg-surface px-4 py-3 text-sm">
      <span><b>Editing as admin.</b> For an approved photographer, packages you add, copy or edit and photos you upload go live right away.</span>
      <Act action={stopEditAsAdmin} fields={{ id, tab }} label="Done editing" />
    </div>
  ) : (
    <div className="mb-6 flex flex-wrap items-center justify-between gap-3 border border-line px-4 py-3 text-sm">
      <span className="text-muted">{tab === "packages" ? "Add services and packages, or copy pricing, for this photographer." : "Add portfolio photos and videos for each service of this photographer."}</span>
      <Act action={startEditAsAdmin} fields={{ id, tab }} label={tab === "packages" ? "Add / edit services & packages" : "Add photos & videos"} variant="primary" />
    </div>
  );
}

const DETAIL_TABS =["profile", "packages", "portfolio", "reviews", "analytics"] as const;
type DetailTab = (typeof DETAIL_TABS)[number];

/** One photographer, everything in one place: profile, packages, portfolio and reviews as tabs (only the open tab loads its data). */
async function Detail({ id, tab, period }: { id: string; tab: DetailTab; period: LeadPeriod }) {
  // "Edit as admin" is on for this photographer: the photographer's own editors load (they act through the cookie).
  const editing = (tab === "packages" || tab === "portfolio") && (await actingTarget())?.id === id;
  const [d, reviews, analytics, servicesData, portfolioData] = await Promise.all([
    getPhotographerDetail(id),
    tab === "reviews" ? getReviews({ photographerId: id }).then((r) => r.rows) : [],
    tab === "analytics" ? getPhotographerAnalytics(id, period) : null,
    editing && tab === "packages" ? getServicesData() : null,
    editing && tab === "portfolio" ? getPortfolioData() : null,
  ]);
  if (!d) return <><PageTitle title="Photographers" /><p className="card p-5 text-sm text-muted">Photographer not found. <Link href="/admin/photographers" className="underline">Back to list</Link></p></>;
  const { p } = d;
  const imgs = (s: string) => d.images.find((i) => i.status === s)?.n ?? 0;
  const href = (t: DetailTab) => `/admin/photographers?view=${id}${t === "profile" ? "" : `&dtab=${t}`}`;
  const pendingPackages = d.packages.filter((k) => k.status === "pending_review").length;
  const withCount = (label: string, n: number) => (n ? `${label} (${n} to review)` : label);
  return (
    <>
      <Link href="/admin/photographers" className="mb-3 inline-block text-sm text-muted underline underline-offset-4">← All photographers</Link>
      <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <h1 className="text-2xl font-extrabold tracking-tight">{p.businessName}</h1>
          <StatusBadge status={p.status} />
        </div>
        <div className="flex flex-wrap items-start gap-2">
          <StatusActions id={p.id} status={p.status} />
          <DeleteAccount action={deletePhotographerAccount} id={p.id} name={p.businessName} />
        </div>
      </div>
      <LinkTabs
        active={tab}
        tabs={[
          { id: "profile", label: "Profile", href: href("profile") },
          { id: "packages", label: withCount("Packages", pendingPackages), href: href("packages") },
          { id: "portfolio", label: withCount("Portfolio", imgs("pending_review")), href: href("portfolio") },
          { id: "reviews", label: "Reviews", href: href("reviews") },
          { id: "analytics", label: "Analytics", href: href("analytics") },
        ]}
      />
    <section className="card mt-6 p-5 sm:p-6">
      {tab === "profile" && <>
      <dl className="grid gap-x-8 gap-y-2 text-sm sm:grid-cols-2">
        <div><dt className="text-muted">Email</dt><dd>{p.email ?? "—"}</dd></div>
        <div><dt className="text-muted">Phone / WhatsApp</dt><dd>{[p.phone, p.whatsapp].filter(Boolean).join(" / ") || "—"}</dd></div>
        <div><dt className="text-muted">Location</dt><dd>{p.otherCity
          ? <>{p.otherCity}, {d.states.find((s) => s.id === p.stateId)?.name} <span className="text-xs text-muted">· typed by photographer, not in the city list. Pick a city in Edit details to list them publicly.</span></>
          : [d.cities.find((c) => c.id === p.cityId)?.name, d.states.find((s) => s.id === p.stateId)?.name].filter(Boolean).join(", ") || "—"}</dd></div>
        <div><dt className="text-muted">Services</dt><dd>{d.services.join(", ") || "—"}</dd></div>
        <div><dt className="text-muted">Smartphones</dt><dd>{d.phones.join(", ") || "—"}</dd></div>
        <div><dt className="text-muted">Submitted for approval</dt><dd>{when(p.submittedAt, "Setup not finished yet")}</dd></div>
        <div><dt className="text-muted">Approved</dt><dd>{when(p.approvedAt, p.status === "approved" ? "Before approval times were recorded" : "Not approved yet")}</dd></div>
        <div><dt className="text-muted">Profile complete</dt><dd>{p.isProfileComplete ? "Yes" : "No"}</dd></div>
        <div><dt className="text-muted">Portfolio images</dt><dd>{imgs("approved")} approved · {imgs("pending_review")} pending · {imgs("rejected")} rejected</dd></div>
      </dl>
      <dl className="mt-2 grid gap-x-8 gap-y-2 text-sm sm:grid-cols-2">
        <div><dt className="text-muted">Public page</dt><dd>/phone-photographers/p/{p.slug}</dd></div>
        <div><dt className="text-muted">Website</dt><dd className="break-all">{link(p.websiteUrl)}</dd></div>
        <div><dt className="text-muted">Instagram</dt><dd className="break-all">{link(p.instagramUrl)}</dd></div>
        <div><dt className="text-muted">YouTube</dt><dd className="break-all">{link(p.youtubeUrl)}</dd></div>
      </dl>

      <h3 className="mb-2 mt-6 text-sm font-bold">Branding</h3>
      <div className="grid gap-4 sm:grid-cols-[repeat(2,120px)_1fr]">
        {([["Logo", p.logoUrl], ["Profile photo", p.profilePhotoUrl]] as const).map(([label, src]) => (
          <div key={label}><Photo src={src} alt={`${p.businessName} ${label}`} className="aspect-square w-full rounded-lg border border-line" sizes="120px" /><p className="mt-1 text-xs text-muted">{label}{!src && " · missing"}</p></div>
        ))}
        <div><Photo src={p.bannerUrl} alt={`${p.businessName} banner`} wide className="aspect-[3/1] w-full rounded-lg border border-line" /><p className="mt-1 text-xs text-muted">Banner{!p.bannerUrl && " · missing"}</p></div>
      </div>
      {p.about && <><h3 className="mb-2 mt-6 text-sm font-bold">About</h3><p className="whitespace-pre-line text-sm">{p.about}</p></>}

      <h3 className="mb-3 mt-6 text-sm font-bold">Edit details</h3>
      <AdminForm action={updatePhotographer} submit="Save details" className="grid gap-4 sm:grid-cols-2">
        <input type="hidden" name="id" value={p.id} />
        <Field label="Business name"><input name="name" required maxLength={150} defaultValue={p.businessName} className="input" /></Field>
        <Field label="Public page URL (the old link redirects to the new one)"><input name="slug" required maxLength={150} defaultValue={p.slug} className="input" /></Field>
        <Field label="Email"><input name="email" type="email" maxLength={255} defaultValue={p.email ?? ""} className="input" /></Field>
        <Field label="Phone"><input name="phone" {...PHONE_INPUT} defaultValue={p.phone ?? ""} className="input" /></Field>
        <Field label="WhatsApp"><input name="whatsapp" {...PHONE_INPUT} defaultValue={p.whatsapp ?? ""} className="input" /></Field>
        <StateCity states={d.states} cities={d.cities} stateId={p.stateId} cityId={p.cityId} otherCity={p.otherCity} areaId={p.areaId} areaName={d.areaName} />
        <Field label="Instagram"><input name="instagramUrl" type="url" maxLength={500} defaultValue={p.instagramUrl ?? ""} className="input" placeholder="https://instagram.com/…" /></Field>
        <Field label="YouTube"><input name="youtubeUrl" type="url" maxLength={500} defaultValue={p.youtubeUrl ?? ""} className="input" placeholder="https://youtube.com/…" /></Field>
        <Field label="Website"><input name="websiteUrl" type="url" maxLength={500} defaultValue={p.websiteUrl ?? ""} className="input" placeholder="https://…" /></Field>
        <Field label="Logo"><AdminImageField name="logoUrl" defaultUrl={p.logoUrl ?? undefined} optional /></Field>
        <Field label="Profile photo"><AdminImageField name="profilePhotoUrl" defaultUrl={p.profilePhotoUrl ?? undefined} optional round /></Field>
        <Field label="Banner" className="sm:col-span-2"><AdminImageField name="bannerUrl" defaultUrl={p.bannerUrl ?? undefined} /></Field>
        <Field label="About" className="sm:col-span-2"><textarea name="about" maxLength={5000} defaultValue={p.about ?? ""} className="input min-h-24" /></Field>
        <div className="sm:col-span-2">
          <p className="label">Smartphones</p>
          <div className="grid gap-x-6 gap-y-1 sm:grid-cols-3">
            {d.models.map((m) => (
              <label key={m.id} className="flex items-center gap-2 py-0.5 text-sm">
                <input type="checkbox" name="modelId" value={m.id} defaultChecked={d.selectedModelIds.has(m.id)} className="accent-brand" />
                {m.brand} {m.name}{!m.active && <span className="text-xs text-muted">(inactive)</span>}
              </label>
            ))}
          </div>
        </div>
      </AdminForm>
      </>}

      {tab === "packages" && <>
      <EditAsAdmin id={id} tab="packages" editing={editing} />
      {/* While editing, the card editor above replaces the long package list below (it has Publish / Reject / Edit). */}
      {servicesData && <ServicesManager data={servicesData} admin={{ portfolioHref: (slug) => `${href("portfolio")}#${slug}` }} />}
      {!servicesData && <>
      {d.packages.length === 0 ? <p className="text-sm text-muted">No packages.</p> : (
        <ul className="divide-y divide-line text-sm">
          {d.packages.map((k) => (
            <li key={k.id} className="py-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="font-semibold">{k.service} · {cap(k.level)} · {k.name}</span>
                <span className="flex flex-wrap items-center gap-3">
                  <PanelPrice base={k.basePrice} offer={k.offerPrice} /><StatusBadge status={k.status} />
                  {(k.status === "draft" || k.status === "pending_review" || k.status === "rejected" || k.status === "inactive") && <Act action={setPackageStatus} fields={{ id: k.id, status: "published" }} label="Publish" variant="primary" />}
                  {k.status === "pending_review" && <Act action={setPackageStatus} fields={{ id: k.id, status: "rejected" }} label="Reject" variant="danger" />}
                  {k.status === "published" && <Act action={setPackageStatus} fields={{ id: k.id, status: "inactive" }} label="Unpublish" />}
                </span>
              </div>
              <div className="mt-2 grid gap-3 sm:grid-cols-[160px_1fr]">
                <div>
                  {k.images.length ? k.images.map((im) => <Photo key={im.url} src={im.url} alt={im.alt ?? k.name} className="aspect-[3/2] w-full rounded-lg border border-line" sizes="160px" />) : <p className="text-xs text-muted">No banner image · cannot be published</p>}
                </div>
                <div className="space-y-1 text-muted">
                  {k.shortDescription && <p>{k.shortDescription}</p>}
                  {k.inclusions && <ul className="list-inside list-disc">{k.inclusions.split(/\r?\n/).filter(Boolean).map((l, n) => <li key={n}>{l}</li>)}</ul>}
                  {k.detailedDescription && <p className="whitespace-pre-line">{k.detailedDescription}</p>}
                  <p className="text-xs">{EXTRAS.map(([key, label]) => `${label}: ${k[key] === null ? "not specified" : k[key] ? "included" : "not included"}`).join(" · ")}</p>
                  <p className="text-xs">{DELIVERABLES.map((d) => `${d.label}: ${k[d.key] ?? "not set"}`).join(" · ")}</p>
                  {k.youtubeUrl && <p className="break-all text-xs">Video: {link(k.youtubeUrl)}</p>}
                </div>
              </div>
              <details className="mt-3 border border-line p-3">
                <summary className="cursor-pointer text-sm font-semibold">Edit package</summary>
                <AdminForm action={updatePackage} submit="Save package" className="mt-3 grid gap-3 sm:grid-cols-2">
                  <input type="hidden" name="id" value={k.id} />
                  <Field label="Base price (₹)"><input name="basePrice" required inputMode="decimal" defaultValue={Number(k.basePrice)} className="input" /></Field>
                  <Field label="Offer price (₹)"><input name="offerPrice" required inputMode="decimal" defaultValue={Number(k.offerPrice)} className="input" /></Field>
                  {DELIVERABLES.map((d) => (
                    <Field key={d.key} label={d.label}><input name={d.key} type="number" required min={d.min} max={d.max} step={1} inputMode="numeric" defaultValue={k[d.key] ?? undefined} className="input" /></Field>
                  ))}
                  <Field label="What's included (one per line)" className="sm:col-span-2"><textarea name="inclusions" required maxLength={4000} defaultValue={k.inclusions ?? ""} className="input min-h-24" /></Field>
                  <Field label="Short description" className="sm:col-span-2"><input name="shortDescription" maxLength={300} defaultValue={k.shortDescription ?? ""} className="input" /></Field>
                  <Field label="Description" className="sm:col-span-2"><textarea name="detailedDescription" maxLength={8000} defaultValue={k.detailedDescription ?? ""} className="input min-h-24" /></Field>
                  <Field label="YouTube video"><input name="youtubeUrl" maxLength={300} defaultValue={k.youtubeUrl ?? ""} className="input" placeholder="https://www.youtube.com/watch?v=…" /></Field>
                  {EXTRA_INPUTS.map(([name, label, key]) => (
                    <Field key={name} label={label}>
                      <select name={name} className="input" defaultValue={tri(k[key])}>
                        <option value="">Not mentioned</option><option value="yes">Included</option><option value="no">Not included</option>
                      </select>
                    </Field>
                  ))}
                </AdminForm>
              </details>
            </li>
          ))}
        </ul>
      )}
      </>}

      </>}

      {tab === "portfolio" && <>
      <EditAsAdmin id={id} tab="portfolio" editing={editing} />
      {portfolioData && <>
        <PortfolioManager data={portfolioData} empty="Add a package in the Packages tab first. Each service with a package gets its own portfolio." />
        <h3 className="mb-3 mt-8 text-sm font-bold">Review images</h3>
      </>}
      {d.portfolio.length === 0 ? <p className="text-sm text-muted">No portfolio uploaded.</p> : d.portfolio.map((s) => (
        <div key={s.name} className="mb-4">
          <p className="text-sm font-semibold">{s.name} <span className="font-normal text-muted">· {s.images.length} images</span></p>
          <details className="mt-1">
            <summary className="cursor-pointer text-xs font-semibold text-muted">Videos ({s.videoUrls.length}) · edit</summary>
            <AdminForm action={updatePortfolioVideos} submit="Save videos" className="mt-2 grid gap-2 sm:max-w-xl">
              <input type="hidden" name="id" value={s.id} />
              {[0, 1, 2].map((n) => <input key={n} name={`video${n + 1}`} maxLength={300} defaultValue={s.videoUrls[n] ?? ""} className="input" placeholder="https://www.youtube.com/watch?v=…" aria-label={`Video ${n + 1}`} />)}
            </AdminForm>
          </details>
          <div className="mt-2 grid grid-cols-3 gap-2 sm:grid-cols-5 lg:grid-cols-6">
            {s.images.map((im) => (
              <div key={im.id}>
                <Photo src={im.url} alt={im.alt ?? s.name} className="aspect-square w-full rounded-lg border border-line" sizes="140px" />
                <div className="mt-1 flex flex-wrap items-center gap-1">
                  <StatusBadge status={im.status} />
                  {im.status !== "approved" && <Act action={setImageStatus} fields={{ id: im.id, status: "approved" }} label="Approve" variant="primary" />}
                  {im.status === "pending_review" && <Act action={setImageStatus} fields={{ id: im.id, status: "rejected" }} label="Reject" variant="danger" />}
                  {im.status === "approved" && <Act action={setImageStatus} fields={{ id: im.id, status: "inactive" }} label="Hide" />}
                </div>
              </div>
            ))}
          </div>
          {s.images.length === 0 && <p className="text-xs text-muted">No images.</p>}
        </div>
      ))}

      </>}

      {tab === "reviews" && (reviews.length === 0 ? <p className="text-sm text-muted">No reviews yet.</p> : <div className="space-y-3">{reviews.map((r) => <ReviewCard key={r.id} r={r} />)}</div>)}

      {analytics && <Analytics id={id} period={period} data={analytics} />}
    </section>
    </>
  );
}

async function PhotographersTab({ sp }: { sp: Params }) {
  const q = first(sp.q) ?? "";
  const status = first(sp.status) ?? "";
  const sort = first(sp.sort) ?? "submitted";
  const page = pageOf(sp.page);
  const { rows, hasNext } = await getPhotographers({ q, status, sort, page });
  return (
    <>
      <div className="mb-4"><Link href="/admin/photographers/add" className="btn-primary btn-sm">Add photographer</Link></div>
      <form className="mb-4 flex flex-col gap-3 sm:flex-row">
        <input name="q"defaultValue={q} className="input sm:max-w-xs" placeholder="Search name, email, phone…" />
        <select name="status" defaultValue={status} className="input sm:max-w-[180px]">
          <option value="">All statuses</option>
          {PHOTOGRAPHER_STATUSES.map((s) => <option key={s} value={s}>{cap(s)}</option>)}
        </select>
        <select name="sort" defaultValue={sort} aria-label="Sort by" className="input sm:max-w-[220px]">
          {Object.entries(PHOTOGRAPHER_SORTS).map(([k, label]) => <option key={k} value={k}>{label}</option>)}
        </select>
        <button className="btn-outline">Filter</button>
      </form>
      <DataTable head={["Photographer", "Location", "Phones", "Submitted", "Approved", "Status", "Actions"]}>
        {rows.length === 0 && <tr><td colSpan={7} className="text-muted">No photographers match.</td></tr>}
        {rows.map((p) => (
          <tr key={p.id}>
            <td className="font-semibold">{p.name}{p.toReview && <span className="ml-2 rounded-full bg-brand px-2 py-0.5 text-xs font-bold text-white">To review</span>}<div className="text-xs font-normal text-muted">{p.email ?? p.phone}</div></td>
            <td className="text-muted">{[p.city, p.state].filter(Boolean).join(", ") || "—"}</td>
            <td className="text-muted">{p.phones.join(", ") || "—"}</td>
            <td className="whitespace-nowrap text-muted">{when(p.submittedAt, "Setup not finished")}</td>
            <td className="whitespace-nowrap text-muted">{when(p.approvedAt, "—")}</td>
            <td><StatusBadge status={p.status} /></td>
            <td>
              <div className="flex flex-wrap items-start gap-2">
                <Link href={`/admin/photographers?view=${p.id}`} className="btn-outline btn-sm">View / Edit</Link>
                <StatusActions id={p.id} status={p.status} />
              </div>
            </td>
          </tr>
        ))}
      </DataTable>
      <Pager path="/admin/photographers" sp={sp} page={page} hasNext={hasNext} />
    </>
  );
}

async function ReviewsTab({ sp }: { sp: Params }) {
  // Reviews publish at once (0049), so there is no queue to default to.
  const status = first(sp.rstatus) ?? "all";
  const photographerId = first(sp.rphotographer) ?? "";
  const serviceId = first(sp.rservice) ?? "";
  const page = pageOf(sp.rpage);
  const [{ rows: reviews, hasNext }, chosen, services] = await Promise.all([
    getReviews({ photographerId, serviceId, status: status === "all" ? undefined : status, page }),
    getPhotographerName(photographerId),
    getServiceOptions(),
  ]);
  return (
    <>
      <form className="mb-4 grid gap-3 sm:grid-cols-4">
        <input type="hidden" name="tab" value="reviews" />
        <PhotographerPicker key={photographerId} name="rphotographer" selected={chosen} any="All photographers" />
        <select name="rservice" defaultValue={serviceId} className="input">
          <option value="">All services</option>
          {services.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
        </select>
        <select name="rstatus" defaultValue={status} className="input">
          <option value="all">All statuses</option>
          {REVIEW_STATUSES.map((s) => <option key={s} value={s}>{cap(s)}</option>)}
        </select>
        <button className="btn-outline">Filter</button>
      </form>
      <div className="space-y-3">
        {reviews.length === 0 && <p className="text-sm text-muted">No reviews match.</p>}
        {reviews.map((r) => <ReviewCard key={r.id} r={r} />)}
      </div>
      <Pager path="/admin/photographers" sp={sp} page={page} hasNext={hasNext} param="rpage" />
    </>
  );
}

export default async function AdminPhotographers({ searchParams }: PageProps<"/admin/photographers">) {
  const sp = await searchParams;
  // One photographer open: only that photographer, never the list.
  const view = first(sp.view);
  if (isUuid(view)) {
    const dtab = DETAIL_TABS.find((t) => t === first(sp.dtab)) ?? "profile";
    return <Detail id={view} tab={dtab} period={leadPeriod(first(sp.period))} />;
  }
  const active = first(sp.tab) === "reviews" ? "reviews" : "list";
  return (
    <>
      <PageTitle title="Photographers" />
      <LinkTabs
        active={active}
        tabs={[
          { id: "list", label: "Photographers", href: "/admin/photographers" },
          { id: "reviews", label: "Reviews", href: "/admin/photographers?tab=reviews" },
        ]}
      />
      <div role="tabpanel" className="pt-6">{active === "reviews" ? <ReviewsTab sp={sp} /> : <PhotographersTab sp={sp} />}</div>
    </>
  );
}
