import Link from "next/link";
import { Suspense } from "react";
import { withUser } from "@/db/with-user";
import { serviceReviews } from "@/db/schema";
import { and, desc, eq, ne } from "drizzle-orm";
import { getUser, roleOf } from "@/lib/auth";
import { LEVEL_LABEL } from "@/lib/format";
import type { PublicReview, ReviewTarget } from "@/lib/public";
import { Modal } from "./Modal";
import { ReviewItem } from "./ReviewItem";
import { ReviewList } from "./ReviewList";
import { ReviewForm } from "./ReviewForm";
import { RatingStars } from "./VerifiedRating";

export { ReviewReply, date } from "./ReviewItem";

/** Customer-specific part: sign-in prompt, own review status, or the form. Needs the session, so it streams separately. */
async function WriteReview({ photographerId, serviceId, targets, path }: { photographerId: string; serviceId: string; targets: ReviewTarget[]; path: string }) {
  const user = await getUser();
  if (!user) {
    const next = encodeURIComponent(`${path}#reviews-${serviceId}`);
    return (
      <Modal label="Write a review" title="Sign in to write a review" subtitle="Only customer accounts can review. You will return to this page afterwards." triggerClass="btn-primary px-8 py-3 text-base">
        <div className="flex flex-wrap gap-3">
          <Link href={`/reviewer/login?next=${next}`} className="btn-primary">Log in</Link>
          <Link href={`/reviewer/register?next=${next}`} className="btn-outline">Sign up</Link>
        </div>
      </Modal>
    );
  }
  if (roleOf(user) !== "customer") {
    return (
      <Modal label="Write a review" title="Customer account needed" subtitle="You are signed in with a photographer or admin account. Only customer accounts can write reviews." triggerClass="btn-primary px-8 py-3 text-base">
        <p className="text-sm">Log out, then log in or sign up as a customer to review this service.</p>
        <div className="mt-4 flex flex-wrap gap-3">
          <Link href={`/reviewer/login?next=${encodeURIComponent(`${path}#reviews-${serviceId}`)}`} className="btn-primary">Customer log in</Link>
        </div>
      </Modal>
    );
  }

  // Package level comes from the public targets: signed-in users cannot read other photographers' packages (0028).
  const levelOf = new Map(targets.flatMap((t) => t.packages).map((k) => [k.id, k.level]));
  const rows = await withUser(user.id, (tx) =>
    tx.select({ packageId: serviceReviews.packageId }).from(serviceReviews)
      .where(and(eq(serviceReviews.reviewerUserId, user.id), eq(serviceReviews.photographerId, photographerId), eq(serviceReviews.serviceId, serviceId), ne(serviceReviews.status, "rejected")))
      .orderBy(desc(serviceReviews.submittedAt)),
  );
  const mine = rows.map((r) => (r.packageId ? levelOf.get(r.packageId) : undefined));
  return (
    <Modal label="Write a review" title="Write a review" triggerClass="btn-primary px-8 py-3 text-base">
      {mine.map((level, i) => (
        <p key={i} className="mb-3 text-sm">
          You reviewed {level ? `the ${LEVEL_LABEL[level]} package` : "this service"}. <Link href="/reviewer/reviews" className="font-semibold text-brand underline">See my reviews</Link>
        </p>
      ))}
      <ReviewForm photographerId={photographerId} serviceId={serviceId} targets={targets} />
    </Modal>
  );
}

export function Reviews({ photographerId, serviceId, targets, path, reviews }: {
  photographerId: string; serviceId: string; targets: ReviewTarget[]; path: string;
  reviews: { count: number; average: number | null; items: PublicReview[] };
}) {
  return (
    <section className="mt-8" aria-labelledby={`reviews-${serviceId}`}>
      <div className="flex flex-wrap items-end justify-between gap-3">
        <h3 id={`reviews-${serviceId}`} className="heading-section">Reviews</h3>
        {reviews.average !== null && (
          <p className="flex items-center gap-2 text-sm">
            <RatingStars rating={reviews.average} />
            <span className="font-semibold">{reviews.average.toFixed(1)}</span>
            <span className="text-muted">({reviews.count} review{reviews.count !== 1 && "s"})</span>
          </p>
        )}
      </div>

      {reviews.items.length === 0 ? (
        <p className="mt-4 text-sm text-muted">No reviews yet. Be the first to review this service.</p>
      ) : (
        /* Keyed: a new review re-renders the server items, and the older pages loaded so far start again. */
        <ReviewList key={`${reviews.count}:${reviews.items[0].id}`} photographerId={photographerId} serviceId={serviceId}
          total={reviews.count} shown={reviews.items.length} last={reviews.items[reviews.items.length - 1]}>
          {reviews.items.map((r) => <ReviewItem key={r.id} r={r} />)}
        </ReviewList>
      )}

      <div className="mt-6">
        <Suspense fallback={null}><WriteReview photographerId={photographerId} serviceId={serviceId} targets={targets} path={path} /></Suspense>
      </div>
    </section>
  );
}
