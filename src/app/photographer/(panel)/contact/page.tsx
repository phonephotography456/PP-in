import { ContactForm } from "@/components/ContactForm";
import { PageTitle } from "@/components/PanelUI";
import { requirePhotographer } from "@/lib/photographer";

export const metadata = { title: "Contact" };

export default async function ContactPage() {
  const user = await requirePhotographer();
  return (
    <>
      <PageTitle title="Contact" sub="Questions about your profile, packages or account? Send us a message and our team will get back to you." />
      <div className="max-w-3xl"><ContactForm email={user.email} /></div>
    </>
  );
}
