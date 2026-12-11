import type { Metadata } from "next";
import { Inter } from "next/font/google";
import "./globals.css";
import { getBranding } from "@/lib/public";
import { SITE_NAME, SITE_URL } from "@/lib/site";

const inter = Inter({ variable: "--font-inter", subsets: ["latin"] });

const baseMetadata: Metadata = {
  metadataBase: new URL(SITE_URL),
  title: { default: SITE_NAME, template: `%s | ${SITE_NAME}` },
  description: "Find smartphone photographers across India and compare their service packages.",
  applicationName: SITE_NAME,
  openGraph: { siteName: SITE_NAME, locale: "en_IN", type: "website" },
  // Rendered only when the owner sets the codes issued by the search consoles.
  verification: {
    google: process.env.GOOGLE_SITE_VERIFICATION || undefined,
    other: process.env.BING_SITE_VERIFICATION ? { "msvalidate.01": process.env.BING_SITE_VERIFICATION } : undefined,
  },
};

/** Admin favicon (Homepage Management) when set; otherwise public/favicon.ico and the generated apple-icon apply. */
export async function generateMetadata(): Promise<Metadata> {
  const { faviconUrl } = await getBranding();
  return faviconUrl ? { ...baseMetadata, icons: { icon: faviconUrl, apple: faviconUrl } } : baseMetadata;
}

// Set only in the production build, so development, tests and staging never report to the live container.
// Trimmed: a value pasted with a stray space or newline would otherwise fail the check and silently drop the tag.
const GTM_RAW = (process.env.GTM_ID ?? "").trim().toUpperCase();
const GTM_ID = /^GTM-[A-Z0-9]+$/.test(GTM_RAW) ? GTM_RAW : undefined;

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html
      lang="en-IN"
      className={`${inter.variable} h-full antialiased`}
    >
      <body className="min-h-full flex flex-col">
        {/* Google Tag Manager (placed immediately after <head>, on every page once) */}
        {GTM_ID && (
          <>
            {/* The gtm.js event is what fires the container's "All Pages" / Initialization triggers. */}
            <script
              dangerouslySetInnerHTML={{
                __html: `window.dataLayer = window.dataLayer || []; window.dataLayer.push({ "gtm.start": new Date().getTime(), event: "gtm.js" });`,
              }}
            ></script>
            <script async src={`https://www.googletagmanager.com/gtm.js?id=${GTM_ID}`}></script>
          </>
        )}
        {children}
      </body>
    </html>
  );
}
