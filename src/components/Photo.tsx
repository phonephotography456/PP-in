import Image from "next/image";

// Public base URL of uploaded images (not a secret; exposed to client components via next.config.ts `env`).
const R2 = process.env.R2_PUBLIC_URL?.replace(/\/+$/, "");
/** Our own files: site assets or R2 uploads. Only these go through the image optimizer (see next.config.ts). */
export const ownImage = (src: string) => src.startsWith("/") || (!!R2 && src.startsWith(R2 + "/"));

const CARD_SIZES = "(min-width:1024px) 25vw, (min-width:640px) 50vw, 100vw";

// Real image or a neutral placeholder block when none is uploaded. Own images (R2 uploads are stored at up to 2400px)
// are served through the Next image optimizer, so each device downloads a WebP/AVIF sized for the slot (`sizes`)
// instead of the original; they lazy-load unless `priority`. Any other URL is shown as is (unoptimized).
export function Photo({ src, alt, className = "", priority = false, wide = false, sizes }: {
  src: string | null | undefined; alt: string; className?: string; priority?: boolean;
  /** Full-width hero / banner. */ wide?: boolean;
  /** Rendered width hint for small slots (avatars, thumbnails); defaults to full width for `wide`, card width otherwise. */ sizes?: string;
}) {
  return (
    <div className={`relative overflow-hidden bg-surface ${className}`}>
      {src ? <Image src={src} alt={alt} fill unoptimized={!ownImage(src)} priority={priority} sizes={sizes ?? (wide ? "100vw" : CARD_SIZES)} className="object-cover" /> : null}
    </div>
  );
}
