import { PanelSkeleton } from "@/components/PanelSkeleton";

// Instant fallback below the shared layout while the page streams in.
export default function AdminLoading() {
  return <PanelSkeleton />;
}
