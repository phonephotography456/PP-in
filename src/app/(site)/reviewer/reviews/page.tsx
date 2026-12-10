import Link from "next/link";
import { and, desc, eq, inArray, ne } from "drizzle-orm";
import { withAnon } from "@/db/with-anon";
import { withUser } from "@/db/with-user";
import { packages, photographers, serviceReviews, services } from "@/db/schema";
import { ReviewReply, date } from "@/components/Reviews";
import { RatingStars } from "@/components/VerifiedRating";
import { requireRole } from "@/lib/auth";
import { LEVEL_LABEL, serviceHref } from "@/lib/format";

export const metadata = { title: "My reviews", robots: { index: false, follow: false } };

/** Every review the signed-in customer wrote, with the photographer's reply. */
export default async function MyReviewsPage() {
  const user = await requireRole("customer", "/reviewer/login");
  const mine = await withUser(user.id, (tx) =>
    tx.select({
      id: serviceReviews.id, rating: serviceReviews.rating, title: serviceReviews.title, text: serviceReviews.reviewText,
      date: serviceReviews.submittedAt, reply: serviceReviews.replyText, repliedAt: serviceReviews.repliedAt,
      photographerId: serviceReviews.photographerId, serviceId: serviceReviews.serviceId, packageId: serviceReviews.packageId,
    }).from(serviceReviews)
      .where(and(eq(serviceReviews.reviewerUserId, user.id), ne(serviceReviews.status, "rejected")))
      .orderBy(desc(serviceReviews.submittedAt)),
  );

  // Names, links and package levels are public data: read as anon (customers cannot read photographers or their packages).
  const ids = <K extends "photographerId" | "serviceId" | "packageId">(k: K) => [...new Set(mine.map((r) => r[k]).filter((v): v is string => !!v))];
  const [pros, svcs, pkgs] = mine.length
    ? await withAnon((tx) => Promise.all([
      tx.select({ id: photographers.id, name: photographers.businessName, slug: photographers.slug }).from(photographers).where(inArray(photographers.id, ids("photographerId"))),
      tx.select({ id: services.id, name: services.name, slug: services.slug }).from(services).where(inArray(services.id, ids("serviceId"))),
      ids("packageId").length ? tx.select({ id: packages.id, level: packages.level }).from(packages).where(inArray(packages.id, ids("packageId"))) : [],
    ]))
    : [[], [], []];
  const pro = new Map(pros.map((p) => [p.id, p]));
  const svc = new Map(svcs.map((s) => [s.id, s]));
  const level = new Map(pkgs.map((k) => [k.id, k.level]));

  return (
    <main className="mx-auto max-w-3xl px-4 py-10">
      <h1 className="text-2xl font-extrabold tracking-tight">My reviews</h1>
      {mine.length === 0 ? (
        <p className="mt-4 text-sm text-muted">You have not written any reviews yet.</p>
      ) : (
        <ul className="mt-6 grid gap-4">
          {mine.map((r) => {
            const p = pro.get(r.photographerId);
            const s = svc.get(r.serviceId);
            const lv = r.packageId ? level.get(r.packageId) : undefined;
            return (
              <li key={r.id} className="card p-5 [overflow-wrap:anywhere]">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  {p ? <Link href={s ? serviceHref(p.slug, s.slug) : `/phone-photographers/p/${p.slug}`} className="font-semibold hover:text-brand">{p.name}</Link> : <span className="font-semibold">Photographer</span>}
                  <span className="badge">{s?.name ?? "Service"}{lv && ` · ${LEVEL_LABEL[lv]} package`}</span>
                </div>
                <p className="mt-2"><RatingStars rating={r.rating} /></p>
                {r.title && <p className="mt-1 font-semibold">{r.title}</p>}
                {r.text && <p className="mt-1 whitespace-pre-line text-sm">{r.text}</p>}
                <p className="mt-2 text-xs text-muted">{date(r.date)}</p>
                {r.reply && <ReviewReply text={r.reply} date={r.repliedAt} />}
              </li>
            );
          })}
        </ul>
      )}
    </main>
  );
}
