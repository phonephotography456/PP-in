import type { Metadata } from "next";
import { Inter } from "next/font/google";
import "./globals.css";
import { getBranding } from "@/lib/public";
import { SITE_NAME, SITE_URL } from "@/lib/site";
import { Analytics } from "@vercel/analytics/next";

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

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html
      lang="en-IN"
      className={`${inter.variable} h-full antialiased`}
    >
      <body className="min-h-full flex flex-col">
        {children}
        <Analytics />
      </body>
    </html>
  );
}
