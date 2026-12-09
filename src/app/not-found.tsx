import type { Metadata } from "next";
import Link from "next/link";

export const metadata: Metadata = { title: "Page not found", robots: { index: false, follow: false } };

// Viewfinder-style 404: the "0" is a camera lens. Pure CSS/SVG, no images, no client JS.
const BLADES = [0, 60, 120, 180, 240, 300];
const corner = "absolute h-8 w-8 border-white/80 sm:h-12 sm:w-12";
const hud = "font-mono text-[10px] uppercase tracking-[0.25em] text-white/50 sm:text-xs";

function Lens() {
  return (
    <svg viewBox="0 0 200 200" aria-hidden className="h-[26vw] max-h-52 min-h-24 w-[26vw] max-w-52 min-w-24">
      <defs>
        <radialGradient id="glass" cx="38%" cy="32%" r="75%">
          <stop offset="0" stopColor="#3a3a3a" />
          <stop offset="0.55" stopColor="#0c0c0c" />
          <stop offset="1" stopColor="#000" />
        </radialGradient>
      </defs>
      <circle cx="100" cy="100" r="96" fill="none" stroke="#fff" strokeWidth="6" />
      <circle cx="100" cy="100" r="84" fill="none" stroke="#fff" strokeOpacity=".25" strokeWidth="1" strokeDasharray="2 5" />
      <circle cx="100" cy="100" r="74" fill="url(#glass)" stroke="#fff" strokeOpacity=".6" strokeWidth="2" />
      <g className="nf-blades" style={{ transformOrigin: "100px 100px" }}>
        {BLADES.map((a) => (
          <path key={a} d="M100 100 L100 34 A66 66 0 0 1 157 67 Z" fill="#fff" fillOpacity=".07" stroke="#fff" strokeOpacity=".5" strokeWidth="1" transform={`rotate(${a} 100 100)`} />
        ))}
      </g>
      <circle cx="100" cy="100" r="22" fill="#000" stroke="#fff" strokeOpacity=".7" strokeWidth="1.5" />
      <circle className="nf-pulse" cx="100" cy="100" r="7" fill="#e11d2e" />
      <ellipse cx="72" cy="62" rx="16" ry="7" fill="#fff" fillOpacity=".22" transform="rotate(-35 72 62)" />
    </svg>
  );
}

export default function NotFound() {
  return (
    <main className="relative isolate flex min-h-screen flex-col items-center justify-center overflow-hidden bg-black px-6 py-16 text-white">
      <style>{`
        @keyframes nf-spin { to { transform: rotate(360deg); } }
        @keyframes nf-blink { 50% { opacity: .15; } }
        @keyframes nf-focus { 0%,100% { transform: scale(1); opacity: .9; } 50% { transform: scale(1.12); opacity: .5; } }
        @keyframes nf-rise { from { opacity: 0; transform: translateY(14px); } to { opacity: 1; transform: none; } }
        .nf-blades { animation: nf-spin 40s linear infinite; }
        .nf-rec { animation: nf-blink 1.4s steps(1) infinite; }
        .nf-pulse { transform-origin: 100px 100px; animation: nf-focus 2.4s ease-in-out infinite; }
        .nf-in { opacity: 0; animation: nf-rise .8s cubic-bezier(.2,.7,.2,1) forwards; }
        @media (prefers-reduced-motion: reduce) { .nf-blades,.nf-rec,.nf-pulse,.nf-in { animation: none; opacity: 1; } }
      `}</style>

      {/* Soft light leaking in from the top, plus film grain-like vignette */}
      <div aria-hidden className="absolute inset-0 -z-10 bg-[radial-gradient(60%_50%_at_50%_0%,rgb(225_29_46/0.22),transparent_70%),radial-gradient(90%_80%_at_50%_50%,transparent_55%,rgb(0_0_0/0.9))]" />
      {/* Rule-of-thirds grid */}
      <div aria-hidden className="absolute inset-6 -z-10 bg-[linear-gradient(to_right,transparent_33.2%,rgb(255_255_255/0.07)_33.3%,transparent_33.5%,transparent_66.4%,rgb(255_255_255/0.07)_66.6%,transparent_66.8%),linear-gradient(to_bottom,transparent_33.2%,rgb(255_255_255/0.07)_33.3%,transparent_33.5%,transparent_66.4%,rgb(255_255_255/0.07)_66.6%,transparent_66.8%)] sm:inset-10" />

      {/* Viewfinder corners and readouts */}
      <span aria-hidden className={`${corner} left-6 top-6 border-l-2 border-t-2 sm:left-10 sm:top-10`} />
      <span aria-hidden className={`${corner} right-6 top-6 border-r-2 border-t-2 sm:right-10 sm:top-10`} />
      <span aria-hidden className={`${corner} bottom-6 left-6 border-b-2 border-l-2 sm:bottom-10 sm:left-10`} />
      <span aria-hidden className={`${corner} bottom-6 right-6 border-b-2 border-r-2 sm:bottom-10 sm:right-10`} />
      <p aria-hidden className={`${hud} absolute left-12 top-8 flex items-center gap-2 sm:left-20 sm:top-12`}>
        <span className="nf-rec inline-block h-2 w-2 rounded-full bg-[#e11d2e]" /> Rec
      </p>
      <p aria-hidden className={`${hud} absolute right-12 top-8 sm:right-20 sm:top-12`}>ISO 404 · f/1.8</p>
      <p aria-hidden className={`${hud} absolute bottom-8 left-12 sm:bottom-12 sm:left-20`}>No subject found</p>
      <p aria-hidden className={`${hud} absolute bottom-8 right-12 sm:bottom-12 sm:right-20`}>Frame 404</p>

      <div className="nf-in flex items-center justify-center gap-[2vw] font-extrabold leading-none tracking-tighter" style={{ animationDelay: ".05s" }}>
        <span aria-hidden className="text-[26vw] sm:text-[11rem]">4</span>
        <Lens />
        <span aria-hidden className="text-[26vw] sm:text-[11rem]">4</span>
        <span className="sr-only">Error 404</span>
      </div>

      <h1 className="nf-in mt-8 text-center text-3xl font-extrabold tracking-tight sm:text-5xl" style={{ animationDelay: ".25s" }}>
        This shot is <span className="text-[#e11d2e]">out of focus.</span>
      </h1>
      <p className="nf-in mt-4 max-w-md text-center text-base text-white/65 sm:text-lg" style={{ animationDelay: ".4s" }}>
        The page you are looking for moved, never existed or was cropped out of the frame. Let&rsquo;s get you back to the good light.
      </p>

      <Link
        href="/"
        className="nf-in group mt-10 inline-flex items-center gap-3 bg-[#e11d2e] px-8 py-4 text-sm font-bold uppercase tracking-[0.2em] text-white transition hover:bg-white hover:text-black focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-white"
        style={{ animationDelay: ".55s" }}
      >
        <span aria-hidden className="transition-transform group-hover:-translate-x-1">&larr;</span>
        Back to home
      </Link>
    </main>
  );
}
