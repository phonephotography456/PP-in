import { CONTACT } from "@/lib/site";

const esc = (s: string) => s.replace(/[&<>"]/g, (c) => `&#${c.charCodeAt(0)};`);

/**
 * The real contact email as a plain mailto link, or a clearly marked placeholder until NEXT_PUBLIC_CONTACT_EMAIL is set.
 * The email_off/email_on comments keep Cloudflare's "Email Address Obfuscation" from replacing it with
 * "[email protected]" and a /cdn-cgi/ link, which crawlers that do not run scripts cannot read.
 */
export function ContactEmail({ className = "underline" }: { className?: string }) {
  if (!CONTACT.email) return <em>[contact email to be added before launch]</em>;
  const email = esc(CONTACT.email);
  return <span dangerouslySetInnerHTML={{ __html: `<!--email_off--><a href="mailto:${email}" class="${esc(className)}">${email}</a><!--email_on-->` }} />;
}
