// Pure markup, no server imports: the public page renders it on the server and "Load more" renders it in the browser.
import { LEVEL_LABEL } from "@/lib/format";
import type { PublicReview } from "@/lib/public";
import { RatingStars } from "./VerifiedRating";

export const date = (d: Date) => d.toLocaleDateString("en-IN", { day: "numeric", month: "short", year: "numeric" });

/** The photographer's reply under a review (public page, customer's and photographer's review lists). */
export function ReviewReply({ text, date: at }: { text: string; date: Date | null }) {
  return (
    <div className="mt-3 border-l-2 border-brand bg-surface px-3 py-2">
      <p className="text-xs font-semibold">Reply from the photographer{at && <span className="font-normal text-muted"> · {date(at)}</span>}</p>
      <p className="mt-1 whitespace-pre-line break-words text-sm">{text}</p>
    </div>
  );
}

export function ReviewItem({ r }: { r: PublicReview }) {
  return (
    <li className="card min-w-0 p-5 [overflow-wrap:anywhere]">
      <div className="flex items-center justify-between gap-2">
        <RatingStars rating={r.rating} />
        {r.level && <span className="badge">{LEVEL_LABEL[r.level]} package</span>}
      </div>
      {r.title && <p className="mt-1 font-semibold">{r.title}</p>}
      {r.text && <p className="mt-1 whitespace-pre-line break-words text-sm">{r.text}</p>}
      <p className="mt-2 text-xs text-muted">{r.name ?? "Customer"} · {date(r.date)}</p>
      {r.reply && <ReviewReply text={r.reply} date={r.repliedAt} />}
    </li>
  );
}
