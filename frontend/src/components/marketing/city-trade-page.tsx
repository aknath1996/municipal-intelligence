import Link from "next/link";
import { ArrowRight, CalendarClock, CheckCircle2, FileSearch, PhoneCall } from "lucide-react";
import { AppShell } from "@/components/layout/app-shell";
import { TrialCta } from "@/components/marketing/trial-cta";
import { MondayRadarSignup } from "@/components/marketing/monday-radar-signup";
import { PublicPreviewStrip } from "@/components/marketing/public-preview-strip";
import { formatDate } from "@/lib/format";
import { PRICE_MONTHLY_USD, TRIAL_DAYS } from "@/lib/legal";
import { getCityTradePreview, getCityTradeStats } from "@/server/public-stats";
import {
  CITIES,
  TRADES,
  CityConfig,
  TradeConfig,
  cityTradeFaq,
  cityTradeH1,
  cityTradePath,
  cityTradeTitle,
  cityTradeUrl,
  SITE_URL,
} from "@/lib/seo-locations";

function JsonLd({ city, trade }: { city: CityConfig; trade: TradeConfig }) {
  const faqs = cityTradeFaq(city, trade);
  const graph = {
    "@context": "https://schema.org",
    "@graph": [
      {
        "@type": "WebPage",
        name: cityTradeTitle(city, trade),
        url: cityTradeUrl(city, trade),
        description: `${trade.label} leads in ${city.name}, Texas from TDLR pre-permit filings and city permits.`,
        isPartOf: { "@type": "WebSite", name: "MinLane", url: SITE_URL },
      },
      {
        "@type": "FAQPage",
        mainEntity: faqs.map((f) => ({
          "@type": "Question",
          name: f.q,
          acceptedAnswer: { "@type": "Answer", text: f.a },
        })),
      },
    ],
  };
  return (
    <script
      type="application/ld+json"
      dangerouslySetInnerHTML={{ __html: JSON.stringify(graph) }}
    />
  );
}

export async function CityTradePage({ city, trade }: { city: CityConfig; trade: TradeConfig }) {
  const [stats, preview] = await Promise.all([
    getCityTradeStats(city.jurisdiction, trade.dbTrade),
    getCityTradePreview(city.jurisdiction, trade.dbTrade, 5),
  ]);

  const otherTrades = TRADES.filter((t) => t.routeSlug !== trade.routeSlug);
  const otherCities = CITIES.filter((c) => c.slug !== city.slug);
  const faqs = cityTradeFaq(city, trade);
  const syncedOn = formatDate(stats?.dataAsOf);

  return (
    <AppShell showBanner={false}>
      <JsonLd city={city} trade={trade} />

      {/* Hero */}
      <section className="space-y-4">
        <nav aria-label="Breadcrumb" className="text-xs text-slate-500">
          <Link href="/" className="hover:underline">Home</Link>
          <span aria-hidden> / </span>
          <span>Texas</span>
          <span aria-hidden> / </span>
          <span className="text-slate-700">{city.name}</span>
        </nav>
        <h1 className="text-3xl font-bold tracking-tight text-slate-900 sm:text-4xl">
          {cityTradeH1(city, trade)}
        </h1>
        <p className="max-w-3xl text-base leading-relaxed text-slate-600">{city.intro(trade)}</p>
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center">
          <TrialCta size="lg" />
          <span className="text-sm text-slate-500">7-day free trial · No credit card · Cancel anytime</span>
        </div>
      </section>

      {/* Live data */}
      <section aria-labelledby="live-data" className="space-y-4">
        <h2 id="live-data" className="text-2xl font-bold text-slate-900">
          {city.name} {trade.label.toLowerCase().replace("commercial ", "")} activity right now
        </h2>
        <LiveCounts city={city} trade={trade} stats={stats} syncedOn={syncedOn} />
        {preview.length > 0 ? (
          <div className="space-y-2">
            <p className="text-sm text-slate-600">
              Recent masked previews — GC contacts unlock inside your free trial:
            </p>
            <PublicPreviewStrip initialItems={preview} embedded />
          </div>
        ) : (
          <p className="rounded-lg border border-slate-200 bg-slate-50 px-4 py-3 text-sm text-slate-600">
            New {city.name} {trade.noun} previews appear here as qualifying commercial projects are filed. Start a
            trial to see every active lead, not just the public sample.
          </p>
        )}
      </section>

      {/* How it works */}
      <section aria-labelledby="how-it-works" className="space-y-4">
        <h2 id="how-it-works" className="text-2xl font-bold text-slate-900">How it works</h2>
        <ol className="grid gap-4 sm:grid-cols-3">
          {[
            {
              icon: FileSearch,
              title: `Pick ${trade.noun} in ${city.name}`,
              body: `Tell us your trade and service area. You're set up for ${trade.label.toLowerCase()} work in ${city.name} in minutes.`,
            },
            {
              icon: CalendarClock,
              title: "We verify permits & TDLR daily",
              body: `Every day we re-sync ${city.name} public permit records and Texas TDLR pre-permit filings, rank them, and filter out dead ones.`,
            },
            {
              icon: PhoneCall,
              title: "Work 5 calls from the 7 AM digest",
              body: "At 7:00 AM Central you get a top-5 GC call list for the day — reach out before your competitors even see the job.",
            },
          ].map((step, i) => (
            <li key={i} className="rounded-xl border border-slate-200 bg-white p-5 shadow-sm">
              <step.icon aria-hidden className="h-6 w-6 text-primary-600" />
              <p className="mt-3 text-sm font-bold text-slate-900">
                {i + 1}. {step.title}
              </p>
              <p className="mt-1 text-sm text-slate-600">{step.body}</p>
            </li>
          ))}
        </ol>
      </section>

      {/* Why early */}
      <section aria-labelledby="why-early" className="space-y-3 rounded-xl border border-sky-200 bg-sky-50 p-6">
        <h2 id="why-early" className="text-xl font-bold text-slate-900">Why early TDLR filings matter</h2>
        <p className="max-w-3xl text-sm leading-relaxed text-slate-700">
          A Texas project registration with the TDLR (Texas Department of Licensing and Regulation) is filed before a
          city issues building or trade permits. It&rsquo;s the earliest public sign a commercial project is real and
          moving. Catching a {city.name} job at the TDLR stage means you can introduce your {trade.noun} company
          while scopes are still being planned &mdash; often weeks or months before the {trade.permitName} is ever
          pulled, and before the job shows up on crowded bid boards.
        </p>
      </section>

      {/* Pricing + CTA */}
      <section aria-labelledby="pricing" className="space-y-4 rounded-xl border border-slate-200 bg-white p-6 shadow-sm">
        <h2 id="pricing" className="text-2xl font-bold text-slate-900">Start free, then ${PRICE_MONTHLY_USD}/month</h2>
        <p className="max-w-3xl text-sm text-slate-600">
          Try every {city.name} {trade.label.toLowerCase()} lead free for {TRIAL_DAYS} days — no credit card. After
          that it&rsquo;s a flat ${PRICE_MONTHLY_USD}/month for your whole company, month-to-month, cancel in one
          click. Not ready? Get a free preview every Monday morning instead.
        </p>
        <div className="flex flex-col gap-3 sm:flex-row">
          <TrialCta size="lg" />
          <Link
            href="#monday-radar"
            className="inline-flex items-center justify-center gap-2 rounded-lg border border-slate-300 bg-white px-6 py-3 text-base font-semibold text-slate-800 hover:bg-slate-50"
          >
            Get the free Monday digest
            <ArrowRight aria-hidden className="h-4 w-4" />
          </Link>
        </div>
      </section>

      {/* Monday radar */}
      <section id="monday-radar" aria-labelledby="radar-title" className="space-y-3 rounded-xl border border-slate-200 bg-slate-50 p-6">
        <h2 id="radar-title" className="text-lg font-bold text-slate-900">Free Monday Radar</h2>
        <p className="max-w-2xl text-sm text-slate-600">
          Three masked Texas commercial project previews in your inbox every Monday at 7:00 AM CT. No credit card, no
          obligation.
        </p>
        <div className="max-w-md">
          <MondayRadarSignup />
        </div>
      </section>

      {/* FAQ */}
      <section aria-labelledby="faq" className="space-y-4">
        <h2 id="faq" className="text-2xl font-bold text-slate-900">
          {city.name} {trade.label.toLowerCase().replace("commercial ", "")} FAQ
        </h2>
        <dl className="space-y-4">
          {faqs.map((f) => (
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

      {/* Internal links */}
      <section aria-labelledby="explore" className="space-y-4 border-t border-slate-200 pt-6">
        <h2 id="explore" className="text-lg font-bold text-slate-900">Explore more MinLane coverage</h2>
        <div className="grid gap-6 sm:grid-cols-2">
          <nav aria-label={`Other trades in ${city.name}`}>
            <p className="mb-2 text-xs font-semibold uppercase tracking-wide text-slate-500">
              Other trades in {city.name}
            </p>
            <ul className="space-y-1.5 text-sm">
              {otherTrades.map((t) => (
                <li key={t.routeSlug}>
                  <Link href={cityTradePath(city, t)} className="text-primary-700 hover:underline">
                    {t.label} leads in {city.name}
                  </Link>
                </li>
              ))}
            </ul>
          </nav>
          <nav aria-label={`${trade.label} in other cities`}>
            <p className="mb-2 text-xs font-semibold uppercase tracking-wide text-slate-500">
              {trade.label} in other Texas cities
            </p>
            <ul className="space-y-1.5 text-sm">
              {otherCities.map((c) => (
                <li key={c.slug}>
                  <Link href={cityTradePath(c, trade)} className="text-primary-700 hover:underline">
                    {trade.label} leads in {c.name}
                  </Link>
                </li>
              ))}
            </ul>
          </nav>
        </div>
        <ul className="flex flex-wrap gap-x-5 gap-y-1.5 text-sm">
          <li><Link href="/" className="text-primary-700 hover:underline">MinLane home</Link></li>
          <li><Link href="/tdlr-project-search" className="text-primary-700 hover:underline">What is TDLR project search?</Link></li>
          <li><Link href="/rfq" className="text-primary-700 hover:underline">GC Quote Desk</Link></li>
          <li><Link href="/data-limitations" className="text-primary-700 hover:underline">What our data can &amp; can&rsquo;t tell you</Link></li>
        </ul>
      </section>
    </AppShell>
  );
}

function LiveCounts({
  city,
  trade,
  stats,
  syncedOn,
}: {
  city: CityConfig;
  trade: TradeConfig;
  stats: Awaited<ReturnType<typeof getCityTradeStats>>;
  syncedOn: string | null;
}) {
  // Never invent numbers. Prefer the trade-specific count; fall back to the
  // city-wide total (clearly labelled); otherwise show no number at all.
  const hasTrade = Boolean(stats && stats.tradeOpenJobs > 0);
  const hasCity = Boolean(stats && stats.cityOpenJobs > 0);

  const cards: { value: string; label: string }[] = [];
  if (hasTrade && stats) {
    cards.push({ value: stats.tradeOpenJobs.toLocaleString(), label: `tracked ${trade.label.toLowerCase()} projects in ${city.name}` });
    cards.push({ value: stats.tradeNewThisWeek.toLocaleString(), label: "filed in the last 7 days" });
  } else if (hasCity && stats) {
    cards.push({ value: stats.cityOpenJobs.toLocaleString(), label: `tracked commercial projects in ${city.name} (all trades)` });
  }

  if (cards.length === 0) {
    return (
      <p className="rounded-lg border border-slate-200 bg-white px-4 py-3 text-sm text-slate-600 shadow-sm">
        {city.name} coverage is live{syncedOn ? `, last synced ${syncedOn}` : ""}. Start a free trial to see current
        {" "}
        {trade.label.toLowerCase()} leads as they are filed.
      </p>
    );
  }

  return (
    <div className="space-y-2">
      <div className="grid gap-3 sm:grid-cols-3">
        {cards.map((c) => (
          <div key={c.label} className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm">
            <div className="text-3xl font-bold tabular-nums text-slate-900">{c.value}</div>
            <div className="mt-1 text-xs text-slate-500">{c.label}</div>
          </div>
        ))}
      </div>
      {syncedOn && <p className="text-xs text-slate-500">Public records last synced {syncedOn}.</p>}
      {!hasTrade && hasCity && (
        <p className="text-xs text-slate-500">
          A {trade.label.toLowerCase()}-specific count for {city.name} will show here as trade-tagged leads build up.
        </p>
      )}
    </div>
  );
}
