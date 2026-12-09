import Link from "next/link";
import { Act, AdminForm } from "@/components/AdminForm";
import { DataTable, Field, PageTitle } from "@/components/PanelUI";
import { PanelPrice } from "@/components/PanelPrice";
import { Photo } from "@/components/Photo";
import { StatusBadge } from "@/components/StatusBadge";
import { Pager } from "@/components/Pager";
import { LinkTabs } from "@/components/Tabs";
import {
  PHOTOGRAPHER_SORTS, PHOTOGRAPHER_STATUSES, REVIEW_STATUSES, getPhotographerDetail, getPhotographerOptions, getPhotographers, getReviews,
  getServiceOptions, isUuid, pageOf,
} from "@/lib/admin-data";
import { StateCity } from "@/components/StateCity";
import { PHONE_INPUT } from "@/lib/validate";
import { setPhotographerStatus, setReviewStatus, updatePhotographer } from "../actions";

export const metadata = { title: "Admin Photographers" };

type Params = Record<string, string | string[] | undefined>;
const first = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v);
const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);
/** Date and time in India time, e.g. "29 Nov 2026, 7:45 pm". */
const when = (d: Date | null, empty: string) =>
  d ? d.toLocaleString("en-IN", { timeZone: "Asia/Kolkata", day: "numeric", month: "short", year: "numeric", hour: "numeric", minute: "2-digit" }) : empty;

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

async function Detail({ id }: { id: string }) {
  const d = await getPhotographerDetail(id);
  if (!d) return <p className="card mb-6 p-5 text-sm text-muted">Photographer not found.</p>;
  const { p } = d;
  const imgs = (s: string) => d.images.find((i) => i.status === s)?.n ?? 0;
  return (
    <section className="card mb-6 p-5 sm:p-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <h2 className="text-lg font-bold">{p.businessName}</h2>
          <StatusBadge status={p.status} />
        </div>
        <div className="flex flex-wrap items-start gap-2">
          <StatusActions id={p.id} status={p.status} />
          <Link href="/admin/photographers" className="btn-outline btn-sm">Close</Link>
        </div>
      </div>
      <dl className="mt-4 grid gap-x-8 gap-y-2 text-sm sm:grid-cols-2">
        <div><dt className="text-muted">Email</dt><dd>{p.email ?? "—"}</dd></div>
        <div><dt className="text-muted">Phone / WhatsApp</dt><dd>{[p.phone, p.whatsapp].filter(Boolean).join(" / ") || "—"}</dd></div>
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

      <h3 className="mb-2 mt-6 text-sm font-bold">Packages</h3>
      {d.packages.length === 0 ? <p className="text-sm text-muted">No packages.</p> : (
        <ul className="divide-y divide-line text-sm">
          {d.packages.map((k) => (
            <li key={k.id} className="py-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="font-semibold">{k.service} · {cap(k.level)} · {k.name}</span>
                <span className="flex items-center gap-3"><PanelPrice base={k.basePrice} offer={k.offerPrice} /><StatusBadge status={k.status} /></span>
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
                  {k.youtubeUrl && <p className="break-all text-xs">Video: {link(k.youtubeUrl)}</p>}
                </div>
              </div>
            </li>
          ))}
        </ul>
      )}

      <h3 className="mb-2 mt-6 text-sm font-bold">Portfolio</h3>
      {d.portfolio.length === 0 ? <p className="text-sm text-muted">No portfolio uploaded.</p> : d.portfolio.map((s) => (
        <div key={s.name} className="mb-4">
          <p className="text-sm font-semibold">{s.name} <span className="font-normal text-muted">· {s.images.length} images</span></p>
          {s.videoUrls.length > 0 && <p className="break-all text-xs text-muted">Videos: {s.videoUrls.map((u, n) => <span key={u}>{n > 0 && ", "}{link(u)}</span>)}</p>}
          <div className="mt-2 grid grid-cols-3 gap-2 sm:grid-cols-5 lg:grid-cols-6">
            {s.images.map((im) => (
              <div key={im.id}>
                <Photo src={im.url} alt={im.alt ?? s.name} className="aspect-square w-full rounded-lg border border-line" sizes="140px" />
                <div className="mt-1"><StatusBadge status={im.status} /></div>
              </div>
            ))}
          </div>
          {s.images.length === 0 && <p className="text-xs text-muted">No images.</p>}
        </div>
      ))}

      <h3 className="mb-3 mt-6 text-sm font-bold">Edit details</h3>
      <AdminForm action={updatePhotographer} submit="Save details" className="grid gap-4 sm:grid-cols-2">
        <input type="hidden" name="id" value={p.id} />
        <Field label="Business name"><input name="name" required maxLength={150} defaultValue={p.businessName} className="input" /></Field>
        <Field label="Email"><input name="email" type="email" maxLength={255} defaultValue={p.email ?? ""} className="input" /></Field>
        <Field label="Phone"><input name="phone" {...PHONE_INPUT} defaultValue={p.phone ?? ""} className="input" /></Field>
        <Field label="WhatsApp"><input name="whatsapp" {...PHONE_INPUT} defaultValue={p.whatsapp ?? ""} className="input" /></Field>
        <StateCity states={d.states} cities={d.cities} stateId={p.stateId} cityId={p.cityId} />
        <Field label="About" className="sm:col-span-2"><textarea name="about" maxLength={5000} defaultValue={p.about ?? ""} className="input min-h-24" /></Field>
      </AdminForm>
    </section>
  );
}

async function PhotographersTab({ sp }: { sp: Params }) {
  const q = first(sp.q) ?? "";
  const status = first(sp.status) ?? "";
  const sort = first(sp.sort) ?? "submitted";
  const view = first(sp.view);
  const page = pageOf(sp.page);
  const { rows, hasNext } = await getPhotographers({ q, status, sort, page });
  return (
    <>
      {isUuid(view) && <Detail id={view} />}
      <form className="mb-4 flex flex-col gap-3 sm:flex-row">
        <input name="q" defaultValue={q} className="input sm:max-w-xs" placeholder="Search name, email, phone…" />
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
            <td className="font-semibold">{p.name}<div className="text-xs font-normal text-muted">{p.email ?? p.phone}</div></td>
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
  // Default to the moderation queue; "all" is an explicit choice.
  const status = first(sp.rstatus) ?? "pending";
  const photographerId = first(sp.rphotographer) ?? "";
  const serviceId = first(sp.rservice) ?? "";
  const page = pageOf(sp.rpage);
  const [{ rows: reviews, hasNext }, photographers, services] = await Promise.all([
    getReviews({ photographerId, serviceId, status: status === "all" ? undefined : status, page }),
    getPhotographerOptions(),
    getServiceOptions(),
  ]);
  return (
    <>
      <form className="mb-4 grid gap-3 sm:grid-cols-4">
        <input type="hidden" name="tab" value="reviews" />
        <select name="rphotographer" defaultValue={photographerId} className="input">
          <option value="">All photographers</option>
          {photographers.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
        </select>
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
        {reviews.map((r) => (
          <div key={r.id} className="card flex flex-col gap-3 p-5 sm:flex-row sm:items-start sm:justify-between">
            <div className="min-w-0">
              <p className="text-brand" aria-label={`${r.rating} out of 5`}>{"★".repeat(r.rating)}<span className="text-line">{"★".repeat(5 - r.rating)}</span></p>
              {r.title && <p className="mt-1 break-words text-sm font-semibold">{r.title}</p>}
              {r.text ? <p className="mt-1 whitespace-pre-line break-words text-sm">{r.text}</p> : <p className="mt-1 text-sm text-muted">No written review.</p>}
              <p className="mt-2 text-xs text-muted">By {r.reviewerName ?? "Customer"}{r.reviewerEmail && ` (${r.reviewerEmail})`} for {r.photographer} · {r.service}{r.level && ` · ${cap(r.level)} package`} · {r.submittedAt.toLocaleDateString("en-IN", { day: "numeric", month: "short", year: "numeric" })}</p>
            </div>
            <div className="flex shrink-0 flex-wrap items-start gap-2">
              <StatusBadge status={r.status} />
              {r.status !== "approved" && <Act action={setReviewStatus} fields={{ id: r.id, status: "approved" }} label="Approve" variant="primary" />}
              {r.status !== "rejected" && <Act action={setReviewStatus} fields={{ id: r.id, status: "rejected" }} label="Reject" variant="danger" />}
            </div>
          </div>
        ))}
      </div>
      <Pager path="/admin/photographers" sp={sp} page={page} hasNext={hasNext} param="rpage" />
    </>
  );
}

export default async function AdminPhotographers({ searchParams }: PageProps<"/admin/photographers">) {
  const sp = await searchParams;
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
