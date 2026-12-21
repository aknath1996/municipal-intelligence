import type { Metadata } from "next";
import { AppShell } from "@/components/layout/app-shell";
import { LegalPage } from "@/components/layout/legal-page";
import { LEGAL } from "@/lib/legal";

export const metadata: Metadata = { title: `Data limitations | ${LEGAL.brand}` };

// The single customer-facing list of what our sources and matching can't tell
// you. Keep in sync with engine/permit_status.py, engine/permit_joiner.py and
// configs/cities/tx_dallas_metro.yaml (lookback windows).
export default function DataLimitationsPage() {
  const mail = <a href={`mailto:${LEGAL.contactEmail}`} className="text-primary-700 underline">{LEGAL.contactEmail}</a>;
  return (
    <AppShell showBanner={false}>
      <LegalPage title="What our data can and can't tell you" updated="December 6, 2026">
        <p>
          {LEGAL.brand} organizes public government records into leads. Those records are incomplete in known ways. This
          page lists every limitation we know about, so you can judge each lead before you spend time on it.
        </p>

        <section>
          <h2>1. What a lead means</h2>
          <ul>
            <li>
              <strong>&ldquo;No matching permit found&rdquo; is not an open bid.</strong> It means the records we check
              show a commercial building permit and no permit for your trade at that address since then. The trade may
              already be under contract, or its permit may not be filed yet.
            </li>
            <li>
              <strong>A Texas project registration (TDLR) is not a permit.</strong> It is an early sign that a project
              is planned. It doesn&rsquo;t say who the general contractor is or when bidding starts.
            </li>
            <li>
              <strong>Call first, Research first, Verify first and Deprioritize are suggestions,</strong> based on the
              record&rsquo;s date, its status and how long trade permits have historically taken in that city. They are
              not deadlines.
            </li>
            <li>
              <strong>The lead score favors $100K&ndash;$3M jobs and recent records.</strong> Projects of $25M and up
              score lower because trade contractors on them are often chosen early. Size comes from the stated value, or
              $100 per square foot when only the building size is listed (Dallas usually lists only size).
            </li>
          </ul>
        </section>

        <section>
          <h2>2. What each source does and doesn&rsquo;t include</h2>
          <ul>
            <li>
              <strong>Fort Worth:</strong> building and trade permits with a status. Void, withdrawn and finaled permits
              never create leads. Applications listed as &ldquo;Incomplete Submittal&rdquo; are always Verify first.
            </li>
            <li>
              <strong>Dallas:</strong> the open-data feed provides building and trade permit records, but <em>no permit status</em>.
              Building permits without a known status are Verify first, never Call today. Check the official city record before calling.
              A confirmed denial cannot generate leads. The date in the open-data feed is not proof that the permit was issued.
            </li>
            <li>
              <strong>Austin and San Antonio:</strong> city open-data feeds with building <em>and</em> separate
              mechanical, electrical and plumbing permits, but <em>no permit status</em>. We flag a building permit with
              no matching trade permit, but every building-permit lead here is Verify first — confirm the permit is live
              with the city before calling.
            </li>
            <li>
              <strong>Arlington:</strong> commercial building permits with a status, but no separate HVAC, electrical or
              plumbing permits. Every Arlington lead is Verify first.
            </li>
            <li>
              <strong>Plano, Frisco, McKinney, Allen and Richardson:</strong> commercial building permits from the Collin
              Central Appraisal District, with <em>no status and no trade permits</em>. They can appear weeks after the
              city issued the permit. Every lead in these cities is Verify first.
            </li>
            <li>
              <strong>Houston, El Paso and Irving:</strong> we have no usable city permit feed for these cities yet, so
              leads here come only from Texas project registrations (TDLR) — an early planning signal, before any city
              permit. We can&rsquo;t tell you whether a trade permit has been filed in these cities.
            </li>
            <li>
              <strong>Texas project registrations (TDLR):</strong> a status, project name, scope, owner and design firm,
              and planned start and completion dates. Completed or closed registrations never create leads. Planned
              dates are the registrant&rsquo;s estimates, not bid deadlines.
            </li>
            <li>
              <strong>Any status we don&rsquo;t recognize</strong> makes the lead Verify first until we review it.
            </li>
          </ul>
        </section>

        <section>
          <h2>3. How records are matched</h2>
          <ul>
            <li>
              <strong>By street address.</strong> Cities don&rsquo;t link a trade permit to the building permit it
              belongs to, so we match on the address. Suite numbers are ignored, so tenants in one building share one
              address.
            </li>
            <li>
              When an address has <strong>more than one active building permit</strong>, the card says so: a trade
              permit there may belong to a different job at the same address.
            </li>
            <li>
              An address written without its street suffix (&ldquo;3102 Oak Lawn&rdquo;) is matched to the same address
              with its suffix (&ldquo;3102 Oak Lawn Ave&rdquo;) when the city has only one such spelling. Different
              suffixes (&ldquo;Rd&rdquo; and &ldquo;Dr&rdquo;) are never assumed to be the same street.
            </li>
            <li>
              <strong>Fort Worth only:</strong> when a permit for your trade was filed on the same parcel under a
              different address, the lead is Verify first, because that permit may cover the job.
            </li>
            <li>
              A Texas registration that only shares a city permit&rsquo;s street address is shown in its own box. Its
              name, companies and dates are never presented as the city permit&rsquo;s.
            </li>
          </ul>
        </section>

        <section>
          <h2>4. How current the data is</h2>
          <ul>
            <li>
              Leads reflect the sources as of our last refresh. Each card shows the record&rsquo;s own date separately
              from the date the lead reached your feed.
            </li>
            <li>
              Each refresh looks back 180 days for city and appraisal-district records and 90 days for Texas
              registrations. Building permits newer than 5 days don&rsquo;t create leads yet, because trade permits are
              often filed within days.
            </li>
            <li>
              Jobs you&rsquo;ve saved or are working (Contacted, Bidding) are rechecked by permit number even after they
              fall outside that window, except appraisal-district records, which have no status to recheck. If a record
              can&rsquo;t be found again, the card says its status is unknown.
            </li>
          </ul>
        </section>

        <section>
          <h2>5. Companies and contacts</h2>
          <ul>
            <li>
              Companies shown come from the records: the owner and design firm on a Texas registration, or the
              contractor on the building permit. They are starting points, not verified bid contacts.
            </li>
            <li>
              We don&rsquo;t collect personal names or phone numbers from these records, and we don&rsquo;t identify the
              general contractor unless the permit names one.
            </li>
            <li>
              &ldquo;Find contact info&rdquo; links open a Google or LinkedIn search for the company name. We don&rsquo;t
              check or store the results.
            </li>
            <li>
              Call openers use only facts from the record and the introduction your company writes. Edit them before
              you use them.
            </li>
          </ul>
        </section>

        <section>
          <h2>6. Found something wrong?</h2>
          <p>
            {LEGAL.brand} is not affiliated with any city, the appraisal district or TDLR. Always verify with the
            project team before you bid. If a record looks wrong, email {mail} and we&rsquo;ll check it.
          </p>
        </section>
      </LegalPage>
    </AppShell>
  );
}
