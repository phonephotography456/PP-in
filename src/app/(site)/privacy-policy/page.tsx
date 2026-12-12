import { getPageEdits } from "@/lib/public";
import { StaticPage } from "@/components/StaticPage";
import { ContactEmail } from "@/components/ContactEmail";
import { pageMetadata } from "@/lib/seo";

export const generateMetadata = async () => pageMetadata({
  edits: await getPageEdits("/privacy-policy"),
  path: "/privacy-policy",
  title: "Privacy Policy",
  description: "How PhonePhotography.in collects, uses and displays information about photographers and reviewers.",
});

// Placeholder wording. Have it reviewed before launch.
export default function PrivacyPage() {
  return (
    <StaticPage path="/privacy-policy" title="Privacy Policy" intro="Last updated: November 2026. Draft text for review.">
      <section>
        <h2>Information we collect</h2>
        <p>For photographers: name, phone, WhatsApp number, email, location, social links, photos and package details. For reviewers: name, email and the reviews you submit.</p>
      </section>
      <section>
        <h2>How we use it</h2>
        <p>We use this information to run the directory, show approved profiles and packages, verify accounts, moderate content and send account emails such as OTP codes.</p>
      </section>
      <section>
        <h2>What is public</h2>
        <p>Approved photographer profiles, published packages, approved portfolio images and approved reviews are visible to everyone. Pending and rejected content is not.</p>
      </section>
      <section>
        <h2>Your choices</h2>
        <p>You can update or delete your account details from your account settings, or contact us to have your data removed.</p>
      </section>
      <section>
        <h2>Contact</h2>
        <p>Questions about privacy? Contact us at <ContactEmail />.</p>
      </section>
    </StaticPage>
  );
}
