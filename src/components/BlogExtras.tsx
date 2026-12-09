import Link from "next/link";
import { Photo } from "./Photo";
import type { TeamMember } from "@/lib/cms";
import { getBlogPosts, getExploreServices } from "@/lib/public";

const ROLE_LABEL = { editor: "Editor", moderator: "Moderator" } as const;

/** Author box: who wrote the post and who reviewed and approved it (name, photo, role, short description, social links). */
export function AuthorBox({ author, reviewer }: { author: TeamMember | null; reviewer: TeamMember | null }) {
  const cards = [{ heading: "Written by", m: author }, { heading: "Reviewed and approved by", m: reviewer }].filter(
    (c): c is { heading: string; m: TeamMember } => !!c.m,
  );
  if (!cards.length) return null;
  return (
    <div className="space-y-4">
      {cards.map(({ heading, m }) => (
        <section key={heading} aria-label={heading} className="card p-5">
          <p className="text-xs font-bold uppercase tracking-wider text-muted">{heading}</p>
          <div className="mt-3 flex items-center gap-3">
            <Photo src={m.imageUrl} alt={m.name} sizes="64px" className="h-16 w-16 shrink-0 rounded-full" />
            <div className="min-w-0">
              <p className="font-bold leading-snug">{m.name}</p>
              <p className="text-sm text-muted">{ROLE_LABEL[m.role]}</p>
            </div>
          </div>
          {m.bio && <p className="mt-3 text-sm leading-relaxed text-muted">{m.bio}</p>}
          {m.social.length > 0 && (
            <ul className="mt-3 flex flex-wrap gap-2">
              {m.social.map((s) => (
                <li key={s.label + s.url}><a href={s.url} target="_blank" rel="noopener noreferrer me" className="badge hover:bg-line">{s.label}</a></li>
              ))}
            </ul>
          )}
        </section>
      ))}
    </div>
  );
}

/** "Written by X, reviewed by Y" line under the title. */
export function Byline({ author, reviewer }: { author: TeamMember | null; reviewer: TeamMember | null }) {
  if (!author && !reviewer) return null;
  return (
    <p className="text-sm text-muted">
      {author && <>Written by <strong className="font-semibold text-ink">{author.name}</strong></>}
      {author && reviewer && " · "}
      {reviewer && <>Reviewed and approved by <strong className="font-semibold text-ink">{reviewer.name}</strong></>}
    </p>
  );
}

const hash = (s: string) => [...s].reduce((h, c) => (h * 31 + c.charCodeAt(0)) >>> 0, 7);

/**
 * Internal links to four service pages. Which four depends on the page (`seed`), so the blog posts do not all send the same
 * links: the set rotates through every service that has published packages.
 */
export async function ExploreServices({ seed }: { seed: string }) {
  const all = await getExploreServices();
  if (!all.length) return null;
  const start = hash(seed) % all.length;
  const picks = Array.from({ length: Math.min(4, all.length) }, (_, i) => all[(start + i) % all.length]);
  return (
    <section aria-labelledby="explore-services" className="mt-14 border-t border-line pt-10">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <h2 id="explore-services" className="heading-section">Explore photography services</h2>
        <Link href="/services" className="text-sm font-semibold underline">All services</Link>
      </div>
      <ul className="mt-5 grid gap-5 sm:grid-cols-2 lg:grid-cols-4">
        {picks.map((s) => (
          <li key={s.slug} className="card group relative overflow-hidden transition hover:border-ink">
            <Photo src={s.image} alt={s.name} sizes="(min-width:1024px) 25vw, (min-width:640px) 50vw, 100vw" className="aspect-[16/10]" />
            <div className="p-4">
              <h3 className="font-bold leading-snug"><Link href={`/services/${s.slug}`} className="after:absolute after:inset-0">{s.name}</Link></h3>
              {s.description && <p className="mt-1 line-clamp-2 text-sm text-muted">{s.description}</p>}
              <p className="mt-3 text-sm font-semibold">View packages →</p>
            </div>
          </li>
        ))}
      </ul>
    </section>
  );
}

/** Up to three other recent posts (internal links between articles). */
export async function RelatedPosts({ exclude }: { exclude?: string }) {
  const { items } = await getBlogPosts(1);
  const posts = items.filter((p) => p.slug !== exclude).slice(0, 3);
  if (!posts.length) return null;
  return (
    <section aria-labelledby="more-posts" className="mt-14 border-t border-line pt-10">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <h2 id="more-posts" className="heading-section">More from the blog</h2>
        <Link href="/blog" className="text-sm font-semibold underline">All articles</Link>
      </div>
      <ul className="mt-5 grid gap-5 sm:grid-cols-2 lg:grid-cols-3">
        {posts.map((p) => (
          <li key={p.slug} className="card group relative overflow-hidden transition hover:border-ink">
            <Photo src={p.image} alt={p.title} sizes="(min-width:1024px) 33vw, (min-width:640px) 50vw, 100vw" className="aspect-[16/9]" />
            <div className="p-4">
              <h3 className="font-bold leading-snug"><Link href={`/blog/${p.slug}`} className="after:absolute after:inset-0">{p.title}</Link></h3>
              {p.excerpt && <p className="mt-1 line-clamp-2 text-sm text-muted">{p.excerpt}</p>}
            </div>
          </li>
        ))}
      </ul>
    </section>
  );
}
