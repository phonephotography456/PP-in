import { notFound } from "next/navigation";
import { LandingPageView } from "@/components/CmsViews";
import { getLandingForEdit, isUuid } from "@/lib/admin-data";

export const metadata = { title: "Preview", robots: { index: false, follow: false } };

/** Admin-only (proxy + RoleGuard + asAdmin/RLS): drafts render exactly as the public page would. */
export default async function PreviewLandingPage({ params, searchParams }: PageProps<"/admin/landing-pages/[id]/preview">) {
  const { id } = await params;
  const lp = isUuid(id) ? await getLandingForEdit(id) : null;
  if (!lp) notFound();
  return (
    <>
      <p className="mb-4 rounded-md border border-line bg-canvas px-4 py-2 text-sm"><strong>Preview</strong> of /{lp.slug} · {lp.status === "published" ? "Published" : "Draft: not visible to visitors"}</p>
      <div className="bg-canvas pb-10"><LandingPageView lp={lp} path={`/admin/landing-pages/${lp.id}/preview`} searchParams={searchParams} /></div>
    </>
  );
}
