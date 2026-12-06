import type { Metadata } from "next";
import { AppShell } from "@/components/layout/app-shell";
import { LegalPage } from "@/components/layout/legal-page";
import { DATA_DISCLAIMER, LEGAL } from "@/lib/legal";

export const metadata: Metadata = { title: `Terms of Service | ${LEGAL.brand}` };

// Draft pending review by a Texas business attorney (see docs/ARCHITECTURE.md, Legal & compliance).
export default function TermsPage() {
  const mail = <a href={`mailto:${LEGAL.contactEmail}`} className="text-primary-700 underline">{LEGAL.contactEmail}</a>;
  return (
    <AppShell showBanner={false}>
      <LegalPage title="Terms of Service" updated={LEGAL.lastUpdated}>
        <p>
          These Terms of Service (&ldquo;Terms&rdquo;) are an agreement between you and {LEGAL.entity}
          (&ldquo;{LEGAL.brand},&rdquo; &ldquo;we,&rdquo; &ldquo;us&rdquo;) for use of {LEGAL.website} and related
          services (the &ldquo;Service&rdquo;). By creating an account or using the Service you agree to these Terms. If
          you use the Service for a company, you confirm you may bind that company, and &ldquo;you&rdquo; includes it.
        </p>

        <section>
          <h2>1. The Service</h2>
          <p>
            {LEGAL.brand} compiles public construction records into ranked sales leads for commercial trade
            contractors. The Service is for business use by contractors and construction professionals only, not for
            consumer or household purposes.
          </p>
        </section>

        <section>
          <h2>2. Public data sources, no affiliation, no warranty</h2>
          <p>{DATA_DISCLAIMER}</p>
          <ul>
            <li>
              Priorities, bid-window estimates and other analysis are our own calculations from those records. They are
              estimates, not facts about any project, and not advice.
            </li>
            <li>
              We do not guarantee that any record is accurate, complete or current, that any project will proceed, or
              that you will win work. You are responsible for verifying project status, scope, licensing, permits and
              specifications before you bid or act.
            </li>
            <li>
              The Service is provided &ldquo;as is&rdquo; and &ldquo;as available.&rdquo; To the fullest extent allowed by
              law we disclaim all warranties, express or implied, including merchantability, fitness for a particular
              purpose, accuracy and non-infringement.
            </li>
          </ul>
        </section>

        <section>
          <h2>3. Accounts</h2>
          <ul>
            <li>You must provide accurate information and a verified email address, and keep your login secure.</li>
            <li>You are responsible for activity under your account and your company&rsquo;s accounts.</li>
            <li>Tell us promptly at {mail} if you suspect unauthorized access.</li>
          </ul>
        </section>

        <section>
          <h2>4. Acceptable use</h2>
          <p>You agree not to:</p>
          <ul>
            <li>resell, sublicense, publish or redistribute the Service or its lead data, except internally within your company;</li>
            <li>scrape, bulk-download or automate access to the Service, or reverse engineer it;</li>
            <li>use the Service to contact consumers, to harass anyone, or for any unlawful or discriminatory purpose;</li>
            <li>
              contact people or businesses in violation of applicable law, including telemarketing, anti-spam (CAN-SPAM)
              and do-not-call rules;
            </li>
            <li>probe, test or circumvent the security of the Service, or interfere with its operation;</li>
            <li>imply that the City of Dallas, TDLR or any government agency endorses you or your bid.</li>
          </ul>
        </section>

        <section>
          <h2>5. Subscriptions, trials and payment</h2>
          <p>
            When paid plans are offered, we will show the price, any free trial period and billing terms before you
            subscribe. Subscriptions renew automatically each billing period until cancelled; you can cancel any time,
            effective at the end of the current period. Fees are non-refundable except where required by law. Prices
            exclude applicable taxes, which we may collect. We may change prices with at least 30 days&rsquo; notice.
          </p>
        </section>

        <section>
          <h2>6. Our property</h2>
          <p>
            The Service, its software, design, rankings and compilations are owned by {LEGAL.entity}. Underlying public
            records remain public. We grant you a limited, non-exclusive, non-transferable right to use the Service for
            your internal business purposes while your account is in good standing.
          </p>
        </section>

        <section>
          <h2>7. Suspension and termination</h2>
          <p>
            You may stop using the Service at any time. We may suspend or end access if you breach these Terms, create
            risk or legal exposure for us or others, or if we discontinue the Service. Sections 2, 6, 8, 9 and 10
            survive termination.
          </p>
        </section>

        <section>
          <h2>8. Limitation of liability</h2>
          <p>
            To the fullest extent allowed by law, {LEGAL.entity} will not be liable for any indirect, incidental,
            special, consequential or punitive damages, or for lost profits, revenue, bids or business opportunities.
            Our total liability for any claim relating to the Service is limited to the amount you paid us in the 12
            months before the claim, or US $100 if greater.
          </p>
        </section>

        <section>
          <h2>9. Indemnification</h2>
          <p>
            You will defend and indemnify {LEGAL.entity} against claims, losses and costs (including reasonable
            attorneys&rsquo; fees) arising from your use of the Service or its data, your bids or communications, or your
            breach of these Terms or the law, including claims by any data source or government agency.
          </p>
        </section>

        <section>
          <h2>10. Governing law</h2>
          <p>
            These Terms are governed by the laws of the State of {LEGAL.governingState}, without regard to conflict-of-law
            rules. Any dispute will be resolved in the state or federal courts located in {LEGAL.venue}, and you consent
            to their jurisdiction.
          </p>
        </section>

        <section>
          <h2>11. Changes and contact</h2>
          <p>
            We may update these Terms; material changes take effect after we post them and notify you, and continued use
            means you accept them. Questions, data corrections or legal notices: {mail}.
          </p>
        </section>
      </LegalPage>
    </AppShell>
  );
}
