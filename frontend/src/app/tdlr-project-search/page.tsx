import type { Metadata } from "next";
import Link from "next/link";
import { CheckCircle2 } from "lucide-react";
import { AppShell } from "@/components/layout/app-shell";
import { TrialCta } from "@/components/marketing/trial-cta";
import { LEGAL, TRIAL_DAYS } from "@/lib/legal";
import { CITIES, TRADES, SITE_URL, cityTradePath, type Faq } from "@/lib/seo-locations";

export const dynamicParams = false;
export const revalidate = 86400;

const PATH = "/tdlr-project-search";
const URL = `${SITE_URL}${PATH}`;
const TITLE = `TDLR Project Search for Texas Commercial Contractors | ${LEGAL.brand}`;
const DESCRIPTION =
  "What a Texas TDLR project registration is, why it appears before city permits and bid boards, what it contains, and how MinLane turns it into early HVAC, electrical and plumbing leads. Free 7-day trial, no credit card.";

export const metadata: Metadata = {
  title: TITLE,
  description: DESCRIPTION,
  alternates: { canonical: URL },
  openGraph: { title: TITLE, description: DESCRIPTION, url: URL, type: "website" },
  robots: { index: true, follow: true },
};

const FAQS: Faq[] = [
  {
    q: "Where does the TDLR data come from?",
    a: "Texas project registrations published by the Texas Department of Licensing and Regulation (TABS program). MinLane is not affiliated with or endorsed by TDLR; we organize the public record into leads.",
  },
  {
    q: "How fresh is it?",
    a: "We re-sync TDLR registrations daily and look back 90 days. Each lead shows the registration's own filing date separately from the date it reached your feed.",
  },
  {
    q: "Are GC contacts included?",
    a: `A TDLR registration names the project owner and design firm, and we show those as starting points — not verified bid contacts. We don't collect personal names or phone numbers. Contact details are unlocked inside the free ${TRIAL_DAYS}-day trial; verify everything before you bid.`,
  },
  {
    q: "Can I cancel?",
    a: `Yes. The ${TRIAL_DAYS}-day trial takes no credit card and the paid plan is month-to-month with one-click cancellation. If you don't subscribe, your account switches to the free Monday Radar.`,
  },
];

function JsonLd() {
  const graph = {
    "@context": "https://schema.org",
    "@graph": [
      {
        "@type": "WebPage",
        name: TITLE,
        url: URL,
        description: DESCRIPTION,
        isPartOf: { "@type": "WebSite", name: "MinLane", url: SITE_URL },
      },
      {
        "@type": "FAQPage",
        mainEntity: FAQS.map((f) => ({
          "@type": "Question",
          name: f.q,
          acceptedAnswer: { "@type": "Answer", text: f.a },
        })),
      },
    ],
  };
  return <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify(graph) }} />;
}

export default function TdlrProjectSearchPage() {
  return (
    <AppShell showBanner={false}>
      <JsonLd />

      <section className="space-y-4">
        <nav aria-label="Breadcrumb" className="text-xs text-slate-500">
          <Link href="/" className="hover:underline">Home</Link>
          <span aria-hidden> / </span>
          <span className="text-slate-700">TDLR project search</span>
        </nav>
        <h1 className="text-3xl font-bold tracking-tight text-slate-900 sm:text-4xl">
          TDLR project search for Texas commercial contractors
        </h1>
        <p className="max-w-3xl text-base leading-relaxed text-slate-600">
          A TDLR project registration is the earliest public record a commercial construction project leaves in Texas.
          If you run an HVAC, electrical or plumbing company, it&rsquo;s the first place a job becomes visible —
          usually before any city permit is pulled and long before it reaches a bid board. This page explains what
          TDLR project search is, what it does and doesn&rsquo;t tell you, and how MinLane turns it into a daily call
          list.
        </p>
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center">
          <TrialCta size="lg" />
          <span className="text-sm text-slate-500">7-day free trial · No credit card</span>
        </div>
      </section>

      <section aria-labelledby="what" className="space-y-3">
        <h2 id="what" className="text-2xl font-bold text-slate-900">What is a TDLR project registration?</h2>
        <p className="max-w-3xl text-sm leading-relaxed text-slate-700">
          The Texas Department of Licensing and Regulation (TDLR) requires certain commercial building projects to be
          registered through its TABS program before construction. The registration records that a real project is
          planned at a location, who is behind it, and roughly when it&rsquo;s expected to start and finish. It is a
          planning-stage filing — not a permit and not a guarantee the job will go to bid.
        </p>
      </section>

      <section aria-labelledby="why" className="space-y-3 rounded-xl border border-sky-200 bg-sky-50 p-6">
        <h2 id="why" className="text-xl font-bold text-slate-900">Why it appears before city permits and bid boards</h2>
        <p className="max-w-3xl text-sm leading-relaxed text-slate-700">
          City building and trade permits are filed once a project is ready to break ground, and bid boards list jobs
          that are already out for competitive bid. A TDLR registration is filed earlier — at the planning stage. That
          head start is the whole point: reaching a project before the {``}
          {TRADES.map((t) => t.noun).join(", ")} scopes are awarded gives a subcontractor time to build a relationship
          with the GC or owner instead of being one of many late bids.
        </p>
      </section>

      <section aria-labelledby="fields" className="space-y-3">
        <h2 id="fields" className="text-2xl font-bold text-slate-900">What a TDLR registration contains</h2>
        <ul className="max-w-3xl space-y-2 text-sm text-slate-700">
          {[
            "Project name and the registration's status",
            "Location (city and general area)",
            "Scope of work and project type",
            "Project owner and the design firm",
            "Planned start and completion dates (the registrant's estimates)",
          ].map((f) => (
            <li key={f} className="flex items-start gap-2">
              <CheckCircle2 aria-hidden className="mt-0.5 h-4 w-4 shrink-0 text-primary-600" />
              <span>{f}</span>
            </li>
          ))}
        </ul>
      </section>

      <section aria-labelledby="limits" className="space-y-3">
        <h2 id="limits" className="text-2xl font-bold text-slate-900">Its limits — read these before you call</h2>
        <ul className="max-w-3xl space-y-2 text-sm text-slate-700">
          {[
            "It does not name the general contractor and does not say when bidding opens.",
            "Planned dates are estimates, not deadlines, and projects slip or stall.",
            "A completed or closed registration is not an open opportunity — MinLane filters those out.",
            "It is not a permit: a registered project may not have filed any trade permit yet.",
          ].map((f) => (
            <li key={f} className="flex items-start gap-2 text-slate-700">
              <span aria-hidden className="mt-1 h-1.5 w-1.5 shrink-0 rounded-full bg-slate-400" />
              <span>{f}</span>
            </li>
          ))}
        </ul>
        <p className="max-w-3xl text-sm text-slate-600">
          See <Link href="/data-limitations" className="text-primary-700 hover:underline">what our data can and can&rsquo;t tell you</Link> for the full list.
        </p>
      </section>

      <section aria-labelledby="how" className="space-y-3">
        <h2 id="how" className="text-2xl font-bold text-slate-900">How MinLane uses TDLR for HVAC, electrical &amp; plumbing</h2>
        <p className="max-w-3xl text-sm leading-relaxed text-slate-700">
          MinLane syncs TDLR registrations daily, keeps the active commercial projects, and cross-checks them against
          city permit data where it exists. For HVAC, electrical and plumbing subcontractors we rank the result and
          send a top-5 call list every morning at 7:00 AM Central. In cities with no usable permit feed — like Houston
          — TDLR is the primary signal; in Dallas, Fort Worth and Austin it complements the city&rsquo;s own building
          and trade permits.
        </p>
      </section>

      {/* City/trade links */}
      <section aria-labelledby="coverage" className="space-y-4">
        <h2 id="coverage" className="text-2xl font-bold text-slate-900">Browse leads by city and trade</h2>
        <div className="grid gap-5 sm:grid-cols-2 lg:grid-cols-4">
          {CITIES.map((city) => (
            <nav key={city.slug} aria-label={`${city.name} leads`} className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm">
              <p className="text-sm font-bold text-slate-900">{city.name}, TX</p>
              <ul className="mt-2 space-y-1.5 text-sm">
                {TRADES.map((trade) => (
                  <li key={trade.routeSlug}>
                    <Link href={cityTradePath(city, trade)} className="text-primary-700 hover:underline">
                      {trade.label} leads
                    </Link>
                  </li>
                ))}
              </ul>
            </nav>
          ))}
        </div>
      </section>

      {/* FAQ */}
      <section aria-labelledby="faq" className="space-y-4">
        <h2 id="faq" className="text-2xl font-bold text-slate-900">TDLR project search FAQ</h2>
        <dl className="space-y-4">
          {FAQS.map((f) => (
            <div key={f.q} className="rounded-xl border border-slate-200 bg-white p-5 shadow-sm">
              <dt className="flex items-start gap-2 text-sm font-bold text-slate-900">
                <CheckCircle2 aria-hidden className="mt-0.5 h-4 w-4 shrink-0 text-primary-600" />
                {f.q}
              </dt>
              <dd className="mt-2 text-sm leading-relaxed text-slate-600">{f.a}</dd>
            </div>
          ))}
        </dl>
      </section>

      <section className="space-y-4 rounded-xl border border-slate-200 bg-white p-6 shadow-sm">
        <h2 className="text-2xl font-bold text-slate-900">See TDLR leads for your trade</h2>
        <p className="max-w-3xl text-sm text-slate-600">
          Start a free {TRIAL_DAYS}-day trial — no credit card — and get your first 7:00 AM call list tomorrow.
        </p>
        <div className="flex flex-wrap gap-x-5 gap-y-2 text-sm">
          <TrialCta size="lg" />
          <Link href="/" className="text-primary-700 hover:underline self-center">MinLane home</Link>
          <Link href="/rfq" className="text-primary-700 hover:underline self-center">GC Quote Desk</Link>
        </div>
      </section>
    </AppShell>
  );
}
