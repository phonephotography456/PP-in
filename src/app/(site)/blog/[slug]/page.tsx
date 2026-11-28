import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { BlogPostView } from "@/components/CmsViews";
import { getBlogPost } from "@/lib/public";
import { clip, pageMetadata, shareImage } from "@/lib/seo";
import { docText, sanitizeDoc } from "@/lib/rich-text";
import { staticParams } from "@/lib/sitemap-data";

// Slugs not prerendered at build render on their first request (then cached). See services/[service]/page.tsx.
export const instant = false;
export const generateStaticParams = () => staticParams((d) => d.blogPosts.map((p) => ({ slug: p.slug })), { slug: "_" });

export async function generateMetadata({ params }: PageProps<"/blog/[slug]">): Promise<Metadata> {
  const { slug } = await params;
  const post = await getBlogPost(slug);
  if (!post) return { title: "Page not found", robots: { index: false } };
  return pageMetadata({
    path: `/blog/${post.slug}`,
    title: post.seoTitle || post.title,
    description: post.metaDescription || post.excerpt || clip(docText(sanitizeDoc(post.content))),
    index: post.isIndexable,
    image: shareImage(post.featuredImageUrl),
  });
}

export default async function BlogPostPage({ params }: PageProps<"/blog/[slug]">) {
  const { slug } = await params;
  const post = await getBlogPost(slug);
  if (!post) notFound();
  return <BlogPostView post={post} />;
}
