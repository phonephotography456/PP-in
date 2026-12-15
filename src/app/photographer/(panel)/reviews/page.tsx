import { Pager } from "@/components/Pager";
import { PanelForm } from "@/components/PanelForm";
import { Field, PageTitle } from "@/components/PanelUI";
import { date } from "@/components/Reviews";
import { RatingStars } from "@/components/VerifiedRating";
import { LEVEL_LABEL } from "@/lib/format";
import { pageOf } from "@/lib/admin-data";
import { getReviewsData } from "@/lib/photographer";
import { replyToReview } from "../actions";

export const metadata = { title: "Reviews" };

export default async function ReviewsPage({ searchParams }: PageProps<"/photographer/reviews">) {
  const sp = await searchParams;
  const page = pageOf(sp.page);
  const { rows: reviews, hasNext } = await getReviewsData(page);
  return (
    <>
      <PageTitle title="Reviews" sub="Reviews customers wrote about your packages. Your reply appears under the review on your public profile." />
      {reviews.length === 0 && page === 1 ? (
        <p className="text-sm text-muted">No reviews yet.</p>
      ) : (
        <div className="grid max-w-3xl gap-4">
          {reviews.map((r) => (
            <div key={r.id} className="card p-5 [overflow-wrap:anywhere]">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <RatingStars rating={r.rating} />
                <span className="badge">{r.service_name}{r.package_level && ` · ${LEVEL_LABEL[r.package_level]} package`}</span>
              </div>
              {r.title && <p className="mt-1 font-semibold">{r.title}</p>}
              {r.review_text && <p className="mt-1 whitespace-pre-line text-sm">{r.review_text}</p>}
              <p className="mt-2 text-xs text-muted">{r.reviewer_name ?? "Customer"} · {date(new Date(r.submitted_at))}</p>
              <PanelForm action={replyToReview} submit={r.reply_text ? "Update reply" : "Post reply"} submitClass="btn-primary btn-sm w-fit" className="mt-4 grid gap-3 border-t border-line pt-4">
                <input type="hidden" name="id" value={r.id} />
                <Field label="Your reply">
                  <textarea name="reply" rows={3} maxLength={1000} defaultValue={r.reply_text ?? ""} className="input" />
                </Field>              </PanelForm>
            </div>
          ))}
        </div>
      )}
      <Pager path="/photographer/reviews" sp={sp} page={page} hasNext={hasNext} />
    </>
  );
}
