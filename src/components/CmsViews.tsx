import Link from "next/link";
import { Suspense } from "react";
import { FiltersBar, FiltersFallback } from "./FiltersBar";
import { JsonLd } from "./JsonLd";
import { DefaultResults } from "./DefaultResults";
import { CardGridSkeleton } from "./Skeletons";
import { NO_PARAMS, PAGE_BUDGET, PackageResults, type SP } from "./Listing";
import { Photo } from "./Photo";
import { RichText } from "./RichText";
import type { Values } from "./SearchFilters";
import type { BlogPost, LandingPage } from "@/lib/cms";
import { blogPostJsonLd, breadcrumbJsonLd } from "@/lib/jsonld";
import { AuthorBox, Byline, ExploreServices, RelatedPosts } from "./BlogExtras";
import { docIsEmpty, sanitizeDoc } from "@/lib/rich-text";

// Public CMS pages. Used by the public routes and, unchanged, by the admin-only draft previews.

export const formatDate = (d: Date | string | null) =>
  d ? new Date(d).toLocaleDateString("en-IN", { day: "numeric", month: "long", year: "numeric", timeZone: "Asia/Kolkata" }) : null;

export function BlogPostView({ post }: { post: BlogPost }) {
  const path = `/blog/${post.slug}`;
  const date = formatDate(post.publishedAt);
  const credited = !!(post.author || post.reviewer);
  return (
    <article className="container-page py-8">
      <JsonLd data={{ "@graph": [blogPostJsonLd(post, post.author, post.reviewer), breadcrumbJsonLd([{ name: "Blog", path: "/blog" }, { name: post.title, path }])] }} />
      <nav aria-label="Breadcrumb" className="mb-3 text-sm text-muted"><Link href="/blog" className="hover:underline">Blog</Link> / {post.title}</nav>
      <h1 className="heading-page max-w-5xl sm:text-4xl">{post.title}</h1>
      <div className="mt-3 space-y-1">
        <Byline author={post.author} reviewer={post.reviewer} />
        {date && <p className="text-sm text-muted"><time dateTime={new Date(post.publishedAt!).toISOString()}>{date}</time></p>}
      </div>
      {post.featuredImageUrl && <Photo wide priority src={post.featuredImageUrl} alt={post.title} className="mt-6 aspect-[16/9] max-h-[32rem] w-full rounded-md" />}
      {/* Full container width (not a narrow column); the author box sits beside the text on large screens and below it on small ones. */}
      <div className={`mt-8 grid gap-10 ${credited ? "lg:grid-cols-[minmax(0,1fr)_21rem]" : ""}`}>
        <RichText doc={post.content} className="min-w-0 max-w-4xl" />
        {credited && <aside aria-label="About the authors" className="lg:sticky lg:top-24 lg:self-start"><AuthorBox author={post.author} reviewer={post.reviewer} /></aside>}
      </div>
      <ExploreServices seed={post.slug} />
      <RelatedPosts exclude={post.slug} />
    </article>
  );
}

/** Filter form values for a landing page's own filters (`lp` = its budget, when it has one). */
const landingValues = (lp: LandingPage): Values | undefined =>
  lp.filters ? { service: lp.filters.service, state: lp.filters.state, city: lp.filters.city, phone: lp.filters.phone, price: lp.budget ? PAGE_BUDGET : undefined } : undefined;

/** Fixed order: 1 banner, 2 filters (pre-filled with the page's filters), 3 live package results, 4 written content. */
export function LandingPageView({ lp, path, searchParams }: { lp: LandingPage; path: string; searchParams: SP }) {
  const values = landingValues(lp);
  const content = sanitizeDoc(lp.content);
  const budget = lp.budget ? { label: lp.budget, min: lp.filters?.minPrice, max: lp.filters?.maxPrice } : null;
  return (
    <>
      <section className="relative">
        <Photo wide priority src={lp.bannerImageUrl} alt={lp.bannerHeading || lp.name} className={`h-[300px] sm:h-[420px] ${lp.bannerImageUrl ? "" : "!bg-ink"}`} />
        <div className="absolute inset-0 bg-gradient-to-t from-scrim/60 via-scrim/10 to-transparent">
          <div className="container-page flex h-full flex-col justify-end pb-14 sm:pb-16">
            <h1 className="text-3xl font-extrabold leading-tight tracking-tight text-on-brand sm:text-5xl">{lp.bannerHeading || lp.name}</h1>
            {lp.bannerSubtitle && <p className="mt-3 max-w-2xl text-on-brand/90 sm:text-lg">{lp.bannerSubtitle}</p>}
          </div>
        </div>
      </section>

      <section className="container-page relative z-10 -mt-8 px-4 sm:px-10">
        <Suspense fallback={<FiltersFallback action={path} defaults={values} budget={budget} />}>
          <FiltersBar action={path} searchParams={searchParams} defaults={values} budget={budget} />
        </Suspense>
      </section>

      <Suspense fallback={<DefaultResults skeleton={<CardGridSkeleton />}><PackageResults searchParams={NO_PARAMS} basePath={path} defaults={lp.filters} /></DefaultResults>}>
        <PackageResults searchParams={searchParams} basePath={path} defaults={lp.filters} />
      </Suspense>

      {!docIsEmpty(content) && (
        <section className="container-page pt-14">
          <RichText doc={content} className="max-w-3xl" />
        </section>
      )}
    </>
  );
}
