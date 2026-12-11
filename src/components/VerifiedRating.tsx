import { CATEGORY_LABEL, type Category } from "@/lib/format";

export function VerifiedSeal({ size = 20 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" className="shrink-0 text-verified" role="img" aria-label="Verified photographer">
      <path d="m12 1.5 2.6 1.9 3.2-.1 1 3 2.6 1.9-1 3 1 3-2.6 1.9-1 3-3.2-.1L12 22.5l-2.6-1.9-3.2.1-1-3-2.6-1.9 1-3-1-3 2.6-1.9 1-3 3.2.1z" fill="currentColor" />
      <path d="m8 12.2 2.8 2.8L16.2 9.6" fill="none" stroke="var(--color-on-brand)" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

const CATEGORY_TEXT: Record<Category, string> = {
  new: "text-[#16A34A]",
  level_1: "text-[#0EA5E9]",
  level_2: "text-[#4F46E5]",
  level_3: "text-[#9333EA]",
  pro: "text-[#D97706]",
};

/** Photographer category chip (New, Level 1-3, Pro); each category has its own text colour. */
export function CategoryBadge({ category, className = "" }: { category: Category; className?: string }) {
  return <span className={`inline-flex items-center rounded-sm border border-line bg-canvas px-2.5 py-1 text-xs font-bold leading-none ${CATEGORY_TEXT[category]} ${className}`} title="Photographer category">{CATEGORY_LABEL[category]}</span>;
}

/** Amazon-style yellow stars, filled to the exact rating (4.3 fills 4 stars and 30% of the fifth). */
export function RatingStars({ rating, className = "" }: { rating: number; className?: string }) {
  const filled = (Math.min(5, Math.max(0, rating)) / 5) * 100;
  return (
    <span className={`relative inline-block whitespace-nowrap leading-none ${className}`} role="img" aria-label={`${rating.toFixed(1)} out of 5 stars`}>
      <span className="text-line" aria-hidden>★★★★★</span>
      <span className="absolute inset-y-0 left-0 overflow-hidden text-star" style={{ width: `${filled}%` }} aria-hidden>★★★★★</span>
    </span>
  );
}

// "Verified" badge next to a photographer's name. Only approved photographers are public.
export function VerifiedBadge() {
  return (
    <span className="inline-flex items-center gap-1 align-middle text-verified" title="Verified photographer">
      <VerifiedSeal />
      <span className="text-xs font-semibold">Verified</span>
    </span>
  );
}
