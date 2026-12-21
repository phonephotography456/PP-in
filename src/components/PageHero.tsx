import type { ReactNode } from "react";
import { Photo } from "./Photo";

/**
 * Full-width banner with the page H1 (and optional text) over it. -mt-16 slides it under the glass site header;
 * the image is 64px taller than its visible height to make up for that.
 */
export function PageHero({ imageUrl, alt, title, text, tall = false, children }: {
  imageUrl: string | null | undefined; alt: string; title: ReactNode; text?: ReactNode;
  /** Homepage size; page heroes are shorter. */ tall?: boolean;
  children?: ReactNode;
}) {
  return (
    <section className="relative -mt-16">
      <Photo wide src={imageUrl} alt={alt} priority
        className={`${tall ? "h-[444px] sm:h-[544px] lg:h-[664px]" : "h-[344px] sm:h-[424px] lg:h-[544px]"} ${imageUrl ? "" : "!bg-ink"}`} />
      <div className="absolute inset-0 bg-gradient-to-t from-scrim/60 via-scrim/10 to-transparent">
        <div className={`container-page flex h-full flex-col justify-end ${tall ? "pb-14 sm:pb-16" : "pb-8 sm:pb-10"}`}>
          <h1 className="text-3xl font-extrabold leading-tight tracking-tight text-on-brand sm:text-5xl">{title}</h1>
          {text && <p data-under-h1 className="mt-3 text-on-brand/90 sm:text-lg">{text}</p>}
          {children}
        </div>
      </div>
    </section>
  );
}
