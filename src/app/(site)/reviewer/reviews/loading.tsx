import { PageSkeleton } from "@/components/Skeletons";

// Own boundary for this signed-in page: a site-wide one would outline every large public page into a
// script-revealed segment, leaving only the skeleton in <main> for crawlers that do not run JS.
export default function ReviewerReviewsLoading() {
  return <PageSkeleton />;
}
