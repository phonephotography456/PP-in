import { PageSkeleton } from "@/components/Skeletons";

// Shown at once on any navigation inside the public site while the next page is prepared.
export default function SiteLoading() {
  return <PageSkeleton />;
}
