import { getPageEdits } from "@/lib/public";
import { ContactForm } from "@/components/ContactForm";
import { pageMetadata } from "@/lib/seo";
import { StaticPage } from "@/components/StaticPage";

export const generateMetadata = async () => pageMetadata({
  edits: await getPageEdits("/contact-us"),
  path: "/contact-us",
  title: "Contact Us",
  description: "Contact PhonePhotography.in about listing as a photographer, your account or finding a photographer.",
});

export default function ContactPage() {
  return (
    <StaticPage path="/contact-us" type="ContactPage" title="Contact Us" intro="Questions about listing as a photographer, your account or finding a photographer?">
      <section>
        <h2>Send us a message</h2>
        <ContactForm />
      </section>
      <section>
        <h2>Enquiring about a photographer?</h2>
        <p>Each photographer lists their own phone and WhatsApp number on their profile and service pages. Contact them directly: PhonePhotography.in does not handle bookings or payments.</p>
      </section>
      <section>
        <h2>Want to list your services?</h2>
        <p>Register as a photographer from the &ldquo;Become a Photographer&rdquo; link in the menu. Our team reviews every profile before it goes live.</p>
      </section>
    </StaticPage>
  );
}
