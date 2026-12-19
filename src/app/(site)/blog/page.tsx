import Link from "next/link";
import { PageHero } from "@/components/PageHero";
import { Suspense } from "react";
import { ExploreServices } from "@/components/BlogExtras";
import { formatDate } from "@/components/CmsViews";
import { Empty, Pagination, readFilters, type SP } from "@/components/Listing";
import { Photo } from "@/components/Photo";
import { PAGE_SIZE, getBlogPosts, getPageEdits } from "@/lib/public";
import { pageInRange, pageMetadata, pagePath, shareImage, withPage } from "@/lib/seo";

const TITLE = "Smartphone photography blog";
const DESCRIPTION = "Tips, guides and ideas for booking a smartphone photographer in India.";

export async function generateMetadata({ searchParams }: PageProps<"/blog">) {
  const { page } = await readFilters(searchParams);
  const { items, total } = await getBlogPosts(page);
  return pageMetadata({
    edits: await getPageEdits("/blog"),
    page,
    path: pagePath("/blog", page),
    title: withPage(TITLE, page),
    description: DESCRIPTION,
    index: total > 0 && pageInRange(page, total, PAGE_SIZE),
    image: shareImage(items[0]?.image),
  });
}

export default async function BlogPage({ searchParams }: PageProps<"/blog">) {
  const { h1, banner } = await getPageEdits("/blog");
  const title = h1 || "Blog";
  return (
    <>
    {banner && <PageHero imageUrl={banner} alt={title} title={title} text={DESCRIPTION} />}
    <div className={`container-page ${banner ? "pb-8 pt-2" : "py-8"}`}>
      {!banner && <h1 className="heading-page">{title}</h1>}
      {!banner && <p className="mt-2 text-muted">{DESCRIPTION}</p>}
      <Suspense fallback={<p className="mt-8 text-sm text-muted">Loading posts…</p>}>
        <Posts searchParams={searchParams} />
      </Suspense>
      <ExploreServices seed="blog" />
    </div>
    </>
  );
}

async function Posts({ searchParams }: { searchParams: SP }) {
  const { page } = await readFilters(searchParams);
  const { items, total } = await getBlogPosts(page);
  if (!items.length) return <div className="mt-8"><Empty title="No posts yet" hint="Check back soon." /></div>;
  return (
    <>
      <ul className="mt-8 grid gap-6 sm:grid-cols-2 lg:grid-cols-3">
        {items.map((p, i) => (
          <li key={p.slug} className="card overflow-hidden">
            <Link href={`/blog/${p.slug}`} className="block h-full">
              <Photo src={p.image} alt={p.title} priority={i === 0} className="aspect-[16/9] w-full" />
              <div className="p-4">
                <h2 className="text-lg font-bold leading-snug">{p.title}</h2>
                {p.publishedAt && <p className="mt-1 text-xs text-muted">{formatDate(p.publishedAt)}</p>}
                {p.excerpt && <p className="mt-2 line-clamp-3 text-sm text-muted">{p.excerpt}</p>}
              </div>
            </Link>
          </li>
        ))}
      </ul>
      <Pagination basePath="/blog" query={{}} page={page} total={total} />
    </>
  );
}
