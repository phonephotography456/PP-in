const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export const str = (v: unknown, max = 255) => (typeof v === "string" ? v.trim().slice(0, max) : "");
export const email = (v: unknown) => {
  const e = str(v).toLowerCase();
  return EMAIL.test(e) ? e : "";
};
export const passwordOk = (v: unknown): v is string => typeof v === "string" && v.length >= 8 && v.length <= 72;
/** Indian mobile number: exactly 10 digits, starting 6-9. Returns "" when invalid. */
/** Value of the city select's "Other" option: the photographer types their place in `otherCity` instead. */
export const OTHER_CITY = "other";
export const phone10 = (v: unknown) => (/^[6-9]\d{9}$/.test(str(v, 20)) ? str(v, 20) : "");
/** Browser-side check matching phone10, for every phone / WhatsApp <input>. */
export const PHONE_INPUT = {
  type: "tel", inputMode: "numeric", pattern: "[6-9][0-9]{9}", maxLength: 10, placeholder: "9876543210",
  title: "Enter a 10-digit mobile number",
} as const;
/** Browser-side check for the required Instagram link (the server action re-checks it). */
export const INSTAGRAM_INPUT = {
  type: "url", pattern: "https://(www\\.)?instagram\\.com/.+", placeholder: "https://instagram.com/yourname",
  title: "Enter your Instagram profile link, e.g. https://instagram.com/yourname",
} as const;
export const otp = (v: unknown) => (/^\d{6}$/.test(str(v, 6)) ? str(v, 6) : "");

export async function body(req: Request): Promise<Record<string, unknown>> {
  try {
    const j = await req.json();
    return j && typeof j === "object" ? (j as Record<string, unknown>) : {};
  } catch {
    return {};
  }
}

export const fail = (error: string, status = 400) => Response.json({ error }, { status });
