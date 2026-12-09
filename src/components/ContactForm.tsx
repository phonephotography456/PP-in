"use client";
import { submitContact } from "@/app/(site)/contact-us/actions";
import { Field } from "@/components/PanelUI";
import { PanelForm } from "@/components/PanelForm";
import { PHONE_INPUT } from "@/lib/validate";

/** Contact form (public Contact Us page and the photographer panel). Messages land in the admin panel under Contact. */
export function ContactForm({ email }: { email?: string | null }) {
  return (
    <PanelForm action={submitContact} submit="Send message" clearOnSuccess className="card grid gap-4 p-5 sm:grid-cols-2 sm:p-6">
      <Field label="Name"><input name="name" required maxLength={120} autoComplete="name" className="input" /></Field>
      <Field label="Email"><input name="email" type="email" required maxLength={254} autoComplete="email" defaultValue={email ?? ""} className="input" /></Field>
      <Field label="Phone"><input name="phone" autoComplete="tel" className="input" {...PHONE_INPUT} /></Field>
      <Field label="Subject"><input name="subject" required maxLength={150} className="input" /></Field>
      <Field label="Message" className="sm:col-span-2"><textarea name="message" required maxLength={3000} rows={5} className="input" /></Field>
    </PanelForm>
  );
}
