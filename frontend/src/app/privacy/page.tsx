import type { Metadata } from "next";
import { AppShell } from "@/components/layout/app-shell";
import { LegalPage } from "@/components/layout/legal-page";
import { LEGAL } from "@/lib/legal";

export const metadata: Metadata = { title: `Privacy Policy | ${LEGAL.brand}` };

// Draft pending review by a Texas business attorney. Keep in sync with what the
// code actually collects (docs/ARCHITECTURE.md, Legal & compliance).
export default function PrivacyPage() {
  const mail = <a href={`mailto:${LEGAL.contactEmail}`} className="text-primary-700 underline">{LEGAL.contactEmail}</a>;
  return (
    <AppShell showBanner={false}>
      <LegalPage title="Privacy Policy" updated={LEGAL.lastUpdated}>
        <p>
          This policy explains what {LEGAL.entity} (&ldquo;{LEGAL.brand}&rdquo;) collects through {LEGAL.website}, how we
          use it, and your choices. {LEGAL.brand} is a business-to-business service for commercial contractors.
        </p>

        <section>
          <h2>1. Information about our users</h2>
          <ul>
            <li>
              <strong>Account information:</strong> your name, email address and sign-in details, handled by our
              authentication provider (Clerk). We use your verified email address to link you to your company account.
            </li>
            <li>
              <strong>Company and usage information:</strong> your company name, the trades you select, and how you mark
              jobs (for example Saved, Contacted, Won), so the Service works for your team.
            </li>
            <li>
              <strong>Technical information:</strong> standard server logs (such as IP address, browser type and request
              times) kept for security and troubleshooting.
            </li>
          </ul>
        </section>

        <section>
          <h2>2. Public records in the Service</h2>
          <p>
            Lead data comes from public government records: city building permits published on each covered
            city&rsquo;s official open-data site (for Collin County cities, the Collin Central Appraisal
            District&rsquo;s public permit dataset on data.texas.gov) and Texas Department of
            Licensing and Regulation (TDLR) project registrations. We focus on commercial properties and businesses. We
            deliberately do not collect the personal contact details (names, phone numbers) shown on TDLR registration
            pages or property-owner names on city permits, we keep only the business name from a permit&rsquo;s
            contractor field, and we do not store trade permits at addresses without a commercial building permit.
          </p>
          <p>
            If you believe a record about you or your business is wrong, or you want personal information removed,
            email {mail}. We will review and correct or remove it where appropriate.
          </p>
        </section>

        <section>
          <h2>3. How we use information</h2>
          <ul>
            <li>to provide, secure and improve the Service, and to support you;</li>
            <li>to send service messages, and (where you opt in) daily lead emails you can unsubscribe from;</li>
            <li>to comply with law and enforce our Terms.</li>
          </ul>
          <p>
            <strong>We do not sell personal information</strong>, and we do not use it for advertising profiles.
          </p>
        </section>

        <section>
          <h2>4. Service providers</h2>
          <p>
            We share information only with providers that run the Service for us under contract: Clerk (sign-in),
            Vercel (hosting) and Neon (database), and, when paid plans launch, a payment processor (Stripe). We may
            disclose information if required by law or to protect rights and safety.
          </p>
        </section>

        <section>
          <h2>5. Cookies</h2>
          <p>
            We use only cookies needed to keep you signed in. We do not use advertising or cross-site tracking cookies.
            Map tiles are loaded from OpenFreeMap, which does not set cookies.
          </p>
        </section>

        <section>
          <h2>6. Retention and security</h2>
          <p>
            We keep account information while your account is active and for a reasonable period afterwards for legal
            and business records, then delete or anonymize it. Data is encrypted in transit, and access is limited by
            role and by company-level isolation in our database.
          </p>
        </section>

        <section>
          <h2>7. Your choices</h2>
          <p>
            You can update your account details in your profile, and ask us to access, correct or delete your personal
            information by emailing {mail}. We will respond within a reasonable time and as required by applicable law,
            including the Texas Data Privacy and Security Act where it applies.
          </p>
        </section>

        <section>
          <h2>8. Children</h2>
          <p>The Service is for businesses and is not directed to anyone under 18.</p>
        </section>

        <section>
          <h2>9. Changes and contact</h2>
          <p>
            We will post updates here and notify you of material changes. Questions or requests: {mail}.
          </p>
        </section>
      </LegalPage>
    </AppShell>
  );
}
