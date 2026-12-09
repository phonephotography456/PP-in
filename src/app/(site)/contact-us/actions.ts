"use server";

import { headers } from "next/headers";
import { sql } from "drizzle-orm";
import { db } from "@/db";
import { contactMessages } from "@/db/schema";
import { dbMessage } from "@/lib/admin";
import { clientIp, userLimit } from "@/lib/rate-limit";
import { email, phone10, str } from "@/lib/validate";

export type ContactResult = { ok?: string; error?: string; field?: string } | null;

/** Public Contact Us form. Validated here again, rate limited per IP, inserted as the `anon` role so RLS applies. */
export async function submitContact(_: ContactResult, fd: FormData): Promise<ContactResult> {
  const name = str(fd.get("name"), 120);
  if (!name) return { error: "Enter your name.", field: "name" };
  const mail = email(fd.get("email"));
  if (!mail || mail.length > 254) return { error: "Enter a valid email address.", field: "email" };
  const rawPhone = str(fd.get("phone"), 20);
  const phone = rawPhone ? phone10(rawPhone) : null;
  if (rawPhone && !phone) return { error: "Enter a 10-digit mobile number.", field: "phone" };
  const subject = str(fd.get("subject"), 150);
  if (!subject) return { error: "Enter a subject.", field: "subject" };
  const message = str(fd.get("message"), 3000);
  if (!message) return { error: "Enter your message.", field: "message" };

  if (!(await userLimit(`contact:ip:${clientIp({ headers: await headers() })}`, 5, 60 * 60_000)).ok) {
    return { error: "Too many messages. Please try again later." };
  }
  try {
    await db.transaction(async (tx) => {
      await tx.execute(sql`select set_config('role', 'anon', true)`);
      await tx.insert(contactMessages).values({ name, email: mail, phone, subject, message });
    });
    return { ok: "Thanks! Your message has been sent. We will get back to you soon." };
  } catch (e) {
    return { error: dbMessage(e) };
  }
}
