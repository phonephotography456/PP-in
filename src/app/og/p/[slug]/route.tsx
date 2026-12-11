import { ImageResponse } from "next/og";
import sharp from "sharp";
import { ownImage } from "@/components/Photo";
import { CATEGORY_LABEL } from "@/lib/format";
import { getProfile } from "@/lib/public";
import { SITE_NAME } from "@/lib/site";

// 1200x630 share card of a photographer page (og:image, see profileMetadata): banner behind, profile photo, name, place,
// category. Sent as a JPEG of ~100 KB: WhatsApp shows the large preview only for a small image (a PNG photo card is ~1 MB).
const W = 1200;
const H = 630;

/** Our own uploads only (never a URL fetched on a visitor's say-so), re-encoded as JPEG: the card renderer cannot read WebP. */
async function asDataUrl(url: string | null, width: number, height: number) {
  if (!url || !ownImage(url) || !/^https:\/\//i.test(url)) return null;
  try {
    const res = await fetch(url, { signal: AbortSignal.timeout(5000) });
    if (!res.ok) return null;
    const jpg = await sharp(Buffer.from(await res.arrayBuffer())).resize(width, height, { fit: "cover" }).jpeg({ quality: 80 }).toBuffer();
    return `data:image/jpeg;base64,${jpg.toString("base64")}`;
  } catch {
    return null;
  }
}

export async function GET(_req: Request, { params }: { params: Promise<{ slug: string }> }) {
  const p = await getProfile((await params).slug);
  if (!p) return new Response("Not found", { status: 404 });

  const [banner, avatar] = await Promise.all([asDataUrl(p.banner, W, H), asDataUrl(p.profilePhoto ?? p.logo, 320, 320)]);
  const place = [p.city, p.state].filter(Boolean).join(", ");
  const services = p.services.map((s) => s.name).slice(0, 3).join(" · ");

  const png = await new ImageResponse(
    (
      <div style={{ width: "100%", height: "100%", display: "flex", position: "relative", background: "#111111", color: "#ffffff" }}>
        {/* eslint-disable-next-line @next/next/no-img-element */}
        {banner && <img src={banner} width={W} height={H} alt="" style={{ position: "absolute", top: 0, left: 0, width: W, height: H, objectFit: "cover" }} />}
        <div style={{ position: "absolute", top: 0, left: 0, width: W, height: H, display: "flex", backgroundImage: "linear-gradient(180deg, rgba(0,0,0,0.15) 0%, rgba(0,0,0,0.45) 45%, rgba(0,0,0,0.88) 100%)" }} />
        <div style={{ position: "absolute", top: 40, left: 56, display: "flex", alignItems: "center", gap: 14, fontSize: 30, fontWeight: 800 }}>
          <div style={{ width: 14, height: 40, background: "#d9232d" }} />
          {SITE_NAME}
        </div>
        <div style={{ position: "absolute", left: 56, right: 56, bottom: 52, display: "flex", alignItems: "center", gap: 36 }}>
          {avatar
            // eslint-disable-next-line @next/next/no-img-element
            ? <img src={avatar} width={190} height={190} alt="" style={{ width: 190, height: 190, borderRadius: 95, border: "6px solid #ffffff", objectFit: "cover" }} />
            : <div style={{ width: 190, height: 190, borderRadius: 95, border: "6px solid #ffffff", background: "#d9232d", display: "flex", alignItems: "center", justifyContent: "center", fontSize: 88, fontWeight: 800 }}>{p.name.charAt(0).toUpperCase()}</div>}
          <div style={{ display: "flex", flexDirection: "column", flex: 1, minWidth: 0 }}>
            <div style={{ display: "flex", alignItems: "center", gap: 16 }}>
              <div style={{ display: "flex", background: "#ffffff", color: "#111111", fontSize: 24, fontWeight: 800, padding: "6px 14px" }}>Verified</div>
              <div style={{ display: "flex", border: "2px solid #ffffff", fontSize: 24, fontWeight: 800, padding: "4px 14px" }}>{CATEGORY_LABEL[p.category]}</div>
            </div>
            <div style={{ display: "flex", marginTop: 14, fontSize: p.name.length > 24 ? 56 : 68, fontWeight: 800, lineHeight: 1.05 }}>{p.name}</div>
            <div style={{ display: "flex", marginTop: 12, fontSize: 30, color: "#ebebeb" }}>
              {["Smartphone photographer", place].filter(Boolean).join(" · ")}
            </div>
            {services && <div style={{ display: "flex", marginTop: 8, fontSize: 26, color: "#cfcfcf" }}>{services}</div>}
          </div>
        </div>
      </div>
    ),
    { width: W, height: H },
  ).arrayBuffer();

  const jpg = await sharp(Buffer.from(png)).jpeg({ quality: 82, mozjpeg: true }).toBuffer();
  return new Response(new Uint8Array(jpg), {
    headers: { "Content-Type": "image/jpeg", "Cache-Control": "public, max-age=3600, s-maxage=86400, stale-while-revalidate=604800" },
  });
}
