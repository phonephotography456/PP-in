import Image from "next/image";

const R2 = process.env.R2_PUBLIC_URL?.replace(/\/+$/, "");
/** Our own files: site assets or R2 uploads. Only these may go through the image optimizer (see next.config.ts). */
const own = (src: string) => src.startsWith("/") || (!!R2 && src.startsWith(R2 + "/"));

// Real image (R2 URL) or a neutral placeholder block when none is uploaded. Card images are `unoptimized`: they are
// already resized WebP on R2. `wide` (full-width hero / banner, server components only): served through the Next
// image optimizer when it is one of our own files, so a phone downloads a screen-sized WebP instead of the up to
// 2400px original. Any other URL stays unoptimized.
export function Photo({ src, alt, className = "", priority = false, wide = false }: { src: string | null | undefined; alt: string; className?: string; priority?: boolean; wide?: boolean }) {
  const optimize = wide && !!src && own(src);
  return (
    <div className={`relative overflow-hidden bg-surface ${className}`}>
      {src ? <Image src={src} alt={alt} fill unoptimized={!optimize} priority={priority} sizes={wide ? "100vw" : "(min-width:1024px) 25vw, (min-width:640px) 50vw, 100vw"} className="object-cover" /> : null}
    </div>
  );
}
