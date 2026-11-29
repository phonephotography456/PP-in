import Image from "next/image";
import Link from "next/link";
import { Act } from "@/components/AdminForm";
import { PanelForm } from "@/components/PanelForm";
import { PageTitle } from "@/components/PanelUI";
import { VideoLinksField } from "@/components/VideoLinksField";
import { StatusBadge } from "@/components/StatusBadge";
import { ImageUpload } from "@/components/ImageUpload";
import { MAX_PORTFOLIO_IMAGES, PORTFOLIO_VIDEO_FIELDS, getPortfolioData } from "@/lib/photographer";
import { deletePortfolioImage, savePortfolioVideos } from "../actions";

export const metadata = { title: "My Portfolio" };

export default async function PortfolioPage() {
  const { portfolios, used } = await getPortfolioData();
  return (
    <>
      <PageTitle title="My Portfolio" sub={`One portfolio for each service you offer. ${used} of ${MAX_PORTFOLIO_IMAGES} images used.`} />

      <div className="space-y-6">
        {portfolios.map((p) => (
          <section key={p.id} id={p.slug} className="card scroll-mt-6 p-5 sm:p-6">
            <h2 className="text-lg font-bold">{p.service}</h2>

            <PanelForm action={savePortfolioVideos} submit="Save videos" className="mt-4 grid gap-3">
              <input type="hidden" name="id" value={p.id} />
              <VideoLinksField names={PORTFOLIO_VIDEO_FIELDS} defaultValues={p.videoUrls} />
            </PanelForm>

            <p className="label mt-5">Photos</p>
            <ImageUpload kind="portfolio" targetId={p.id} remaining={MAX_PORTFOLIO_IMAGES - used} />
            <div className="mt-4 grid grid-cols-2 gap-3 sm:grid-cols-4 lg:grid-cols-6">
              {p.images.map((img) => (
                <div key={img.id}>
                  <div className="relative aspect-square overflow-hidden bg-surface">
                    <Image src={img.imageUrl} alt={img.altText ?? p.service} fill unoptimized className="object-cover" />
                  </div>
                  <div className="mt-1 flex items-center justify-between gap-1">
                    <StatusBadge status={img.status} />
                    {img.status !== "inactive" && <Act action={deletePortfolioImage} fields={{ id: img.id }} label="✕" variant="danger" confirm="Delete this image?" />}
                  </div>
                </div>
              ))}
              {!p.images.length && <p className="col-span-full text-sm text-muted">No photos yet.</p>}
            </div>
          </section>
        ))}
        {!portfolios.length && (
          <p className="card p-6 text-sm text-muted">
            Add a package in <Link href="/photographer/services" className="font-semibold text-ink underline underline-offset-4">Services &amp; Packages</Link> first. Each service with a package gets its own portfolio here.
          </p>
        )}
      </div>
    </>
  );
}
