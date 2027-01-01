import type { Metadata } from "next";
import Link from "next/link";
import { AlertTriangle, BadgeCheck, Building2, CheckCircle2, Clock, FileSearch, MapPin, MapPinned, Minus, Phone, ShieldCheck, Sparkles, Zap } from "lucide-react";
import { AppShell } from "@/components/layout/app-shell";
import { MondayRadarSignup } from "@/components/marketing/monday-radar-signup";
import { PublicPreviewStrip } from "@/components/marketing/public-preview-strip";
import { MobileTrialBar, TrialCta } from "@/components/marketing/trial-cta";
import { formatDate } from "@/lib/format";
import { DFW_TIME_ZONE } from "@/lib/priority";
import { PRICE_6MO_MONTHS, PRICE_6MO_SAVINGS_USD, PRICE_6MO_USD, PRICE_MONTHLY_USD, TRIAL_DAYS } from "@/lib/legal";
import { getPublicCoverage, getPublicPreview, getPublicStats, PublicCity, PublicPreviewItem, PublicStats } from "@/server/public-stats";
import { cityLandingPath, cityTradePath, CITIES, TRADES, SITE_URL } from "@/lib/seo-locations";

const HOMEPAGE_TITLE = "MinLane | Texas Commercial HVAC, Electrical & Plumbing Leads";
const HOMEPAGE_DESCRIPTION =
  "Catch Texas commercial HVAC, electrical & plumbing jobs early. Daily 7 AM top-5 GC calls from TDLR pre-permit filings and city permits. Free 7-day trial, no credit card.";

export const metadata: Metadata = {
  title: HOMEPAGE_TITLE,
  description: HOMEPAGE_DESCRIPTION,
  alternates: { canonical: SITE_URL },
  openGraph: {
    title: HOMEPAGE_TITLE,
    description: HOMEPAGE_DESCRIPTION,
    url: SITE_URL,
    siteName: "MinLane",
    type: "website",
  },
  twitter: {
    card: "summary_large_image",
    title: HOMEPAGE_TITLE,
    description: HOMEPAGE_DESCRIPTION,
  },
};

// Live, aggregate-only numbers; refreshed at most hourly.
export const revalidate = 3600;

const REASSURANCE = [
  "No credit card",
  "No annual contract",
  "Automatic free Monday digest if you don't upgrade",
];

const STEPS = [
  {
    title: "Pick your trades & cities",
    body: "Set up your company in 2 minutes for commercial HVAC, electrical, or plumbing across 13 Texas cities — DFW, Austin, Houston, San Antonio & El Paso.",
  },
  {
    title: "We verify city permits & GCs daily",
    body: "Every morning we pull city permits, TDLR registrations, live statuses, and building contractors — automatically filtering out denied, expired, and finished jobs.",
  },
  {
    title: "Work 5 calls from Today or your 7 AM email",
    body: "Open your 7:00 AM digest or Today queue to see who to call first, copy a job-specific opener, log a 1-line note, and get reminded to follow up.",
  },
];

const BENEFITS = [
  {
    icon: Clock,
    title: "Real GCs, applicants & design firms",
    body: "Every card starts with a Contact Path — naming the building contractor, permit applicant, or TDLR design firm with direct links to the official city record.",
  },
  {
    icon: FileSearch,
    title: "Filtered to remove expired & closed permits",
    body: "Automated status checks screen out void, denied, expired, Pending CO, and completed permits where cities publish live status codes.",
  },
  {
    icon: MapPinned,
    title: "5-call Today workflow + 7 AM digest",
    body: "No 3,000-row spreadsheets. Clear your top 5 calls from your phone, jot a 1-line call note, and let Follow up bring warm bids back automatically.",
  },
];

const COMPARISON_ROWS = [
  {
    feature: "Project Focus",
    minlane: "Commercial Focus ($100K+) — HVAC, Electrical & Plumbing only",
    cheap: "85%+ Residential — floods your inbox with pools, roofs, and fences",
    enterprise: "Everything — bloated national feeds full of heavy civil and out-of-scope RFPs",
  },
  {
    feature: "When You Catch the Job",
    minlane: "Pre-Permit (TDLR Filings) — weeks before trade bids open",
    cheap: "Post-Permit — often after the GC already locked in their subs",
    enterprise: "Crowded Bid Window — blasted to dozens of competing subs at once",
  },
  {
    feature: "GC Contact Info",
    minlane: "Cross-Checked GC Phones, Bid-Desk Emails & Sub Portals (where published)",
    cheap: "Raw Public Row Only — often blank contractor fields; you skip-trace",
    enterprise: "Gated or Capped — extra fees for contact reveals or seat add-ons",
  },
  {
    feature: "Dead & Closed Jobs",
    minlane: "Filtered to Remove Expired & Closed Permits — automated status checks screen out void, denied & expired rows where published",
    cheap: "Unfiltered Dump — sends raw city rows regardless of status",
    enterprise: "Manual Filtering — requires hours of sifting through stale listings",
  },
  {
    feature: "Daily Workflow",
    minlane: "5-Call Today Queue + 7 AM Digest — finish outreach in 15 mins",
    cheap: "300–500 Row Spreadsheet — you figure out who to call and what to say",
    enterprise: "Complex Software — built for full-time bid coordinators, not busy owners",
  },
  {
    feature: "Pricing & Seats",
    minlane: `$${PRICE_MONTHLY_USD}/mo Flat — unlimited company seats, cancel in 1 click`,
    cheap: "$20–$49/mo — cheap, but wastes hours of estimator labor",
    enterprise: "$2,400–$6,000+/yr — strict annual lock-in + per-seat charges",
  },
];

const FREE_RADAR_FEATURES = [
  "Top 3 new Texas commercial builds & TDLR filings every Monday at 7:00 AM",
  "Project scope, square footage, city & stated dollar value",
  "General Contractor & design firm contacts blurred (upgrade anytime for full access)",
  "No credit card or password required",
];

const PLAN_FEATURES = [
  "All 3 trades included (Commercial HVAC, Electrical & Plumbing)",
  "All 13 Texas cities + early TDLR pre-permit filings (DFW, Austin, Houston, San Antonio & El Paso)",
  "Publicly listed GC & design firm office phones, bid-desk emails & subcontractor portals",
  "Bonus (Beta): Direct GC bid invites via our GC Quote Desk (/rfq) — matched by trade & city, capped at 3 subs per trade as GCs post jobs",
  "7:00 AM daily 5-call digest, pre-built call openers & follow-up reminders",
  "Unlimited estimators & seats on one company account",
];

const faq = () => [
  {
    q: "Where does the data come from?",
    a: "We aggregate and organize public municipal permit data across our 13 Texas cities (DFW, Austin, Houston, San Antonio, and El Paso) and state project registrations from the Texas Department of Licensing and Regulation (TDLR). We match records by address and, where separate trade permit records are published, flag projects with no matching trade permit on file.",
  },
  {
    q: "Are these records public?",
    a: "Yes. Building permits and Texas TDLR project registrations are public government records published under Texas open-records laws. MinLane organizes official public data feeds for commercial projects and businesses—excluding residential homeowner records.",
  },
  {
    q: "How fresh are the leads?",
    a: "Timing varies by source. Each lead shows the public-record date separately from when it reached your feed, so an older filing doesn't look like a new project.",
  },
  {
    q: "Which trades and areas do you cover?",
    a: "Commercial HVAC, electrical, and plumbing jobs for projects of $100K+ or 2,500+ sq ft across 13 Texas cities. Dallas, Fort Worth, Austin, and San Antonio publish separate trade permits, so we can flag open scopes with high confidence. Plano, Frisco, McKinney, Allen, Arlington, Richardson, and Irving surface commercial building permits and early TDLR registrations. Houston and El Paso are covered by TDLR early-registration signals that catch projects before the city permit is even filed.",
  },
  {
    q: "Do I need a credit card for the trial?",
    a: `No. Your ${TRIAL_DAYS}-day trial starts as soon as you set up your company, with no card required.`,
  },
  {
    q: "What happens when the trial ends?",
    a: `We never charge you without asking. To keep daily 7:00 AM calls and full GC & design firm contacts, subscribe for $${PRICE_MONTHLY_USD}/month—month-to-month with one-click cancellation. If you don't subscribe after ${TRIAL_DAYS} days, your account automatically switches to our Free Monday Radar so you still see 3 masked Texas commercial project previews every Monday morning (GC contacts locked until you upgrade).`,
  },
  {
    q: "Can I cancel?",
    a: "Anytime. There are no contracts, and you keep access until the end of the period you paid for.",
  },
];

function compactUsd(value: number): string {
  if (value >= 1_000_000_000) return `$${(value / 1_000_000_000).toFixed(1)}B`;
  if (value >= 1_000_000) return `$${Math.round(value / 1_000_000)}M`;
  return `$${Math.round(value).toLocaleString()}`;
}

function LiveStats({ stats, coverage }: { stats: PublicStats; coverage: PublicCity[] }) {
  const items = [
    { value: stats.openJobs.toLocaleString(), label: "tracked Texas commercial projects" },
    { value: stats.newThisWeek.toLocaleString(), label: "projects with a filing in the last 7 days" },
    { value: compactUsd(stats.statedValueUsd), label: "in stated project value" },
  ];
  return (
    <section aria-label="Live numbers" className="rounded-2xl border border-slate-200 bg-white p-5 sm:p-6">
      <dl className="grid gap-4 sm:grid-cols-3">
        {items.map((i) => (
          <div key={i.label} className="text-center">
            <dd className="text-3xl font-bold tabular-nums text-slate-900">{i.value}</dd>
            <dt className="text-sm text-slate-600">{i.label}</dt>
          </div>
        ))}
      </dl>
      {coverage.length > 0 && (
        <>
          <ul aria-label="Cities covered" className="mt-5 flex flex-wrap justify-center gap-2">
            {coverage.map((c) => {
              const href = cityLandingPath(c.jurisdiction);
              const inner = (
                <>
                  <MapPinned aria-hidden className="h-3.5 w-3.5 text-primary-600" />
                  <span className="font-medium">{c.name}</span>
                  <span className="tabular-nums text-slate-500">{c.openJobs.toLocaleString()} tracked</span>
                </>
              );
              return (
                <li key={c.jurisdiction}>
                  {href ? (
                    <Link
                      href={href}
                      className="inline-flex items-center gap-1.5 rounded-full bg-slate-100 px-3 py-1 text-sm text-slate-700 transition-colors hover:bg-primary-50 hover:text-primary-800 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary-600"
                    >
                      {inner}
                    </Link>
                  ) : (
                    <span className="inline-flex items-center gap-1.5 rounded-full bg-slate-100 px-3 py-1 text-sm text-slate-700">
                      {inner}
                    </span>
                  )}
                </li>
              );
            })}
          </ul>
          <div className="mt-4 rounded-xl border border-slate-200 bg-slate-50 px-4 py-3 text-left text-sm text-slate-700">
            <p>
              <strong className="text-slate-900">Coverage by signal strength:</strong> Dallas, Fort Worth, Austin, and
              San Antonio publish separate trade permits — we flag open HVAC, electrical, and plumbing scopes with high
              confidence. The DFW suburbs (Plano, Frisco, McKinney, Allen, Arlington, Richardson) and Irving surface
              commercial building permits and early TDLR registrations. Houston and El Paso are covered by TDLR
              early-registration signals, giving you a pre-permit head start before bid boards see the project.
            </p>
          </div>
        </>
      )}
      <p className="mt-4 text-center text-xs text-slate-500">
        HVAC {stats.hvacJobs.toLocaleString()} · Electrical {stats.electricalJobs.toLocaleString()} · Plumbing{" "}
        {stats.plumbingJobs.toLocaleString()} tracked projects by trade
        {stats.dataAsOf && ` · Latest import: ${formatDate(stats.dataAsOf, DFW_TIME_ZONE)}`}
      </p>
    </section>
  );
}

function LiveTodayPreview({ stats, preview }: { stats: PublicStats | null; preview: PublicPreviewItem[] }) {
  return (
    <section aria-labelledby="workspace-preview-title" className="pt-6">
      <div className="mb-3 flex flex-wrap items-baseline justify-between gap-2">
        <div>
          <p className="text-xs font-bold uppercase tracking-wider text-primary-700">Inside the Live Workspace</p>
          <h2 id="workspace-preview-title" className="text-xl font-bold text-slate-900 sm:text-2xl">
            Your 7:00 AM 5-call queue — not a 3,000-row permit dump
          </h2>
        </div>
        <TrialCta label="Open live workspace →" className="!px-3.5 !py-1.5 !text-xs" />
      </div>

      <div className="overflow-hidden rounded-2xl border border-slate-300 bg-slate-50 shadow-lg">
        <div className="flex items-center justify-between border-b border-slate-200 bg-slate-900 px-4 py-2.5 text-xs text-slate-300">
          <div className="flex items-center gap-1.5">
            <span className="h-2.5 w-2.5 rounded-full bg-rose-400/80" aria-hidden />
            <span className="h-2.5 w-2.5 rounded-full bg-amber-400/80" aria-hidden />
            <span className="h-2.5 w-2.5 rounded-full bg-emerald-400/80" aria-hidden />
            <span className="ml-2 rounded bg-slate-800 px-2.5 py-0.5 font-mono text-[11px] text-slate-300">
              minlane.com/today
            </span>
          </div>
          <span className="hidden text-[11px] font-medium text-emerald-400 sm:inline">Live 7:00 AM CST sync</span>
        </div>

        <div className="space-y-4 p-4 sm:p-5">
          {stats && stats.openJobs > 0 && (
            <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-3 md:grid-cols-5">
              {[
                { label: "Tracked Open Jobs", val: stats.openJobs.toLocaleString(), tone: "border-slate-200 bg-white text-slate-900" },
                { label: "Filed Last 7d", val: stats.newThisWeek.toLocaleString(), tone: "border-sky-200 bg-sky-50/70 text-sky-900" },
                { label: "Commercial HVAC", val: stats.hvacJobs.toLocaleString(), tone: "border-slate-200 bg-white text-slate-900" },
                { label: "Electrical", val: stats.electricalJobs.toLocaleString(), tone: "border-slate-200 bg-white text-slate-900" },
                { label: "Plumbing", val: stats.plumbingJobs.toLocaleString(), tone: "border-slate-200 bg-white text-slate-900" },
              ].map((k) => (
                <div key={k.label} className={`rounded-xl border px-3 py-2.5 ${k.tone}`}>
                  <p className="text-[10px] font-bold uppercase tracking-wide opacity-75">{k.label}</p>
                  <p className="mt-0.5 text-lg font-extrabold tabular-nums">{k.val}</p>
                </div>
              ))}
            </div>
          )}

          <PublicPreviewStrip initialItems={preview} embedded />

          <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-sky-200 bg-sky-50/60 px-3.5 py-2.5 text-xs">
            <span className="font-semibold text-sky-950">Every card in Today includes 1-click actions:</span>
            <div className="flex flex-wrap gap-1.5 font-semibold">
              <span className="rounded-md bg-primary-700 px-2.5 py-1 text-white">Copy Call Opener</span>
              <span className="rounded-md border border-slate-300 bg-white px-2.5 py-1 text-slate-700">Log 1-Line Note</span>
              <span className="rounded-md border border-emerald-300 bg-emerald-50 px-2.5 py-1 text-emerald-900">Set Follow-Up</span>
              <span className="rounded-md border border-slate-300 bg-white px-2.5 py-1 text-slate-700">Open City Record</span>
            </div>
          </div>
        </div>
      </div>
    </section>
  );
}

function LiveSpotlightLeadCard({ item }: { item: PublicPreviewItem }) {
  const isTdlr = item.source === "TDLR Pre-Permit";
  const valueLabel = item.estimated_value ? compactUsd(item.estimated_value) : null;
  const sqftLabel = item.sqft ? `${Math.round(item.sqft).toLocaleString()} sq ft` : null;

  return (
    <article className="rounded-xl border border-slate-200 bg-white shadow-sm">
      <div className="divide-y divide-slate-100 p-4 sm:p-6">
        <div className="space-y-3 pb-4">
          <div className="flex flex-wrap items-start justify-between gap-4">
            <div className="min-w-0 flex-1">
              <div className="flex flex-wrap items-center gap-2">
                <span className="inline-flex items-center gap-1 rounded-full bg-sky-100 px-2.5 py-0.5 text-[11px] font-bold uppercase tracking-wide text-sky-900">
                  <Sparkles aria-hidden className="h-3 w-3" /> Live · {item.source}
                </span>
                <span className="rounded-full bg-slate-100 px-2.5 py-0.5 text-[11px] font-semibold text-slate-700">
                  Filed {formatDate(item.filed_date, DFW_TIME_ZONE)}
                </span>
              </div>
              <h3 className="mt-2 text-lg font-bold leading-snug text-slate-900 sm:text-xl">
                {item.project_title}
              </h3>
              <p className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-sm text-slate-600">
                <span className="inline-flex items-center gap-1">
                  <MapPin aria-hidden className="h-3.5 w-3.5 shrink-0" /> {item.city}, TX{item.zip_code ? ` ${item.zip_code}` : ""}
                </span>
                {sqftLabel && (
                  <>
                    <span aria-hidden>·</span>
                    <span className="font-medium text-slate-800">{sqftLabel}</span>
                  </>
                )}
              </p>
            </div>
            {valueLabel && (
              <div className="shrink-0 text-right">
                <p className="text-xl font-bold tabular-nums text-slate-900 sm:text-2xl">{valueLabel}</p>
                <p className="text-[11px] uppercase tracking-wide text-slate-500">Stated value</p>
              </div>
            )}
          </div>

          <div className="rounded-lg border border-sky-200 bg-sky-50 px-3.5 py-2.5 text-sm text-sky-950">
            <p>
              <strong>{isTdlr ? "Early Bid Window:" : "Commercial Permit Signal:"}</strong>{" "}
              {isTdlr
                ? "Registered with Texas TDLR at the pre-permit stage—reach out early to ask when HVAC, electrical, and plumbing bids open."
                : "Active commercial building permit pulled directly from city open data with closed, void, and expired statuses screened out."}
            </p>
          </div>
        </div>

        <section aria-label="Contact Path" className="py-4 text-sm">
          <div className="flex flex-wrap items-baseline justify-between gap-x-2">
            <p className="font-semibold text-slate-900">Contact Path</p>
            <a href="#pricing" className="text-xs font-semibold text-primary-700 hover:underline">
              Unlock full GC phone &amp; bid-desk email in {TRIAL_DAYS}-day trial →
            </a>
          </div>
          <dl className="mt-2.5 grid gap-2.5 sm:grid-cols-2">
            <div className="flex items-start gap-2 rounded-lg bg-slate-50 px-3 py-2">
              <Building2 aria-hidden className="mt-0.5 h-4 w-4 shrink-0 text-slate-500" />
              <div>
                <dt className="text-[11px] uppercase tracking-wide text-slate-500">General Contractor / Design Firm</dt>
                <dd className="font-mono text-xs text-slate-400 select-none blur-[2.5px]">████████ Builders LLC</dd>
              </div>
            </div>
            <div className="flex items-start gap-2 rounded-lg bg-slate-50 px-3 py-2">
              <Phone aria-hidden className="mt-0.5 h-4 w-4 shrink-0 text-emerald-600" />
              <div>
                <dt className="text-[11px] uppercase tracking-wide text-slate-500">Office Phone &amp; Bid Desk Email</dt>
                <dd className="text-xs font-medium text-slate-700">Publicly listed contacts &amp; sub portal linked in app</dd>
              </div>
            </div>
          </dl>
          <div className="mt-3 rounded-lg border border-slate-200 bg-slate-50 px-3.5 py-2.5 text-xs text-slate-700">
            <p className="font-semibold uppercase tracking-wide text-[10px] text-slate-500">
              Sample 7:00 AM Pre-Built Call Opener (auto-filled for this job)
            </p>
            <p className="mt-1 leading-relaxed text-slate-800">
              &ldquo;Hi, this is [Your Name] with [Your Company]. I saw the{" "}
              {isTdlr ? "Texas TDLR project registration" : "commercial building permit"} for{" "}
              <strong>{item.project_title}</strong> in <strong>{item.city}, TX</strong>
              {sqftLabel ? ` (${sqftLabel})` : ""}. Could you point me to whoever handles HVAC, electrical, or plumbing
              bids and let me know when you expect to take numbers?&rdquo;
            </p>
          </div>
          <p className="mt-2.5 text-[11px] text-slate-500">
            Users are solely responsible for complying with applicable telemarketing (TCPA), Do-Not-Call, and CAN-SPAM rules before contacting any listed business.
          </p>
        </section>
      </div>
    </article>
  );
}

const ORG_JSON_LD = {
  "@context": "https://schema.org",
  "@type": "Organization",
  name: "MinLane",
  url: SITE_URL,
  logo: `${SITE_URL}/icon.png`,
  description: HOMEPAGE_DESCRIPTION,
};

export default async function HomePage() {
  const [stats, coverage, preview] = await Promise.all([
    getPublicStats(),
    getPublicCoverage(),
    getPublicPreview(5),
  ]);
  const FAQ = faq();

  return (
    <>
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify(ORG_JSON_LD) }} />
      <AppShell showBanner={false}>
      {/* Hero — Deep Slate Blueprint */}
      <section className="relative overflow-hidden rounded-3xl border border-slate-800 bg-slate-950 px-6 py-10 text-center text-white shadow-xl sm:px-10 sm:py-14">
        <div
          aria-hidden
          className="pointer-events-none absolute inset-0 opacity-20"
          style={{
            backgroundImage:
              "linear-gradient(to right, rgba(148,163,184,0.22) 1px, transparent 1px), linear-gradient(to bottom, rgba(148,163,184,0.22) 1px, transparent 1px)",
            backgroundSize: "32px 32px",
          }}
        />
        <div className="relative z-10">
          <p className="mx-auto mb-4 inline-flex items-center gap-2 rounded-full border border-sky-400/30 bg-sky-500/10 px-3.5 py-1 text-xs font-semibold uppercase tracking-wide text-sky-200">
            <Zap aria-hidden className="h-3.5 w-3.5 text-sky-400" /> Texas Commercial HVAC · Electrical · Plumbing
          </p>
          <h1 className="mx-auto max-w-3xl text-2xl font-bold tracking-tight text-white sm:text-4xl md:text-5xl">
            Catch Texas commercial jobs early—before the bid boards get crowded
          </h1>
          <p className="mx-auto mt-4 max-w-2xl text-base leading-relaxed text-slate-300 sm:text-lg">
            We monitor early TDLR filings and city permits across 13 Texas cities — DFW, Austin, Houston, San Antonio
            & El Paso — filter out closed records, and send your top 5 GC calls—with publicly listed office phones, bid-desk
            emails, and subcontractor portals—every morning at 7:00 AM.
          </p>
          <div className="mt-8 flex flex-col items-center justify-center gap-3 sm:flex-row">
            <TrialCta label={`Start free ${TRIAL_DAYS}-day trial`} />
            <a
              href="#free-radar"
              className="rounded-lg border border-slate-700 bg-slate-900/80 px-5 py-3 text-sm font-medium text-slate-200 hover:bg-slate-800"
            >
              Or get free Monday job alerts &rarr;
            </a>
          </div>
          <ul className="mt-6 flex flex-wrap justify-center gap-x-5 gap-y-1.5 text-xs text-slate-300">
            {REASSURANCE.map((item) => (
              <li key={item} className="inline-flex items-center gap-1.5">
                <CheckCircle2 aria-hidden className="h-3.5 w-3.5 text-emerald-400" /> {item}
              </li>
            ))}
          </ul>
        </div>
      </section>

      {stats && stats.openJobs > 0 && <LiveStats stats={stats} coverage={coverage} />}

      <LiveTodayPreview stats={stats} preview={preview} />

      {/* Live spotlight card */}
      {preview[0] && (
        <section id="sample" aria-labelledby="sample-title" className="scroll-mt-20 space-y-3 pt-6">
          <div className="flex flex-wrap items-baseline justify-between gap-2">
            <h2 id="sample-title" className="text-sm font-semibold uppercase tracking-wide text-slate-600">
              Live Texas commercial spotlight — pulled directly from today&rsquo;s feed
            </h2>
            <span className="text-xs text-slate-500">GC contacts masked until {TRIAL_DAYS}-day trial</span>
          </div>
          <LiveSpotlightLeadCard item={preview[0]} />
        </section>
      )}

      {/* How it works */}
      <section aria-labelledby="how" className="pt-8">
        <h2 id="how" className="mb-4 text-2xl font-bold text-slate-900">How it works</h2>
        <ol className="grid gap-4 sm:grid-cols-3">
          {STEPS.map((s, i) => (
            <li key={s.title} className="rounded-xl border border-slate-200 bg-white p-5">
              <span className="mb-3 flex h-8 w-8 items-center justify-center rounded-full bg-primary-100 font-bold text-primary-800">
                {i + 1}
              </span>
              <h3 className="font-semibold text-slate-900">{s.title}</h3>
              <p className="mt-1 text-sm text-slate-600">{s.body}</p>
            </li>
          ))}
        </ol>
      </section>

      {/* Why */}
      <section aria-labelledby="why" className="pt-8">
        <h2 id="why" className="mb-4 text-2xl font-bold text-slate-900">Why contractors use MinLane</h2>
        <div className="grid gap-4 sm:grid-cols-3">
          {BENEFITS.map(({ icon: Icon, title, body }) => (
            <div key={title} className="rounded-xl border border-slate-200 bg-white p-5">
              <Icon aria-hidden className="mb-3 h-6 w-6 text-primary-600" />
              <h3 className="font-semibold text-slate-900">{title}</h3>
              <p className="mt-1 text-sm text-slate-600">{body}</p>
            </div>
          ))}
        </div>
      </section>

      {/* Why Switch — Goldilocks Comparison Table */}
      <section aria-labelledby="why-switch" className="pt-8">
        <div className="mb-6 max-w-3xl">
          <h2 id="why-switch" className="text-2xl font-bold text-slate-900 sm:text-3xl">
            Why Texas Commercial Estimators Switch to MinLane
          </h2>
          <p className="mt-2 text-sm leading-relaxed text-slate-600 sm:text-base">
            Cheap permit lists dump 400 residential roofs into your inbox with no phone numbers. Enterprise bid boards
            lock you into $2,400+/year contracts for crowded public RFPs. MinLane gives your estimating team 5 commercial GC calls with publicly listed contacts every morning at 7:00 AM.
          </p>
        </div>

        <div className="overflow-x-auto rounded-2xl border border-slate-200 bg-white shadow-sm">
          <table className="w-full min-w-[680px] border-collapse text-left text-sm">
            <thead>
              <tr className="border-b border-slate-200 bg-slate-50/80">
                <th className="w-[18%] px-4 py-4 text-xs font-bold uppercase tracking-wide text-slate-500">
                  What Matters
                </th>
                <th className="w-[30%] border-x border-primary-200 bg-primary-50/70 px-4 py-4">
                  <span className="mb-1 inline-block rounded-full bg-primary-700 px-2 py-0.5 text-[10px] font-bold uppercase tracking-wider text-white">
                    Best for Commercial Subs
                  </span>
                  <div className="text-sm font-bold text-slate-950">MinLane (${PRICE_MONTHLY_USD}/mo)</div>
                </th>
                <th className="w-[26%] px-4 py-4 text-xs font-bold uppercase tracking-wide text-slate-600">
                  Cheap Permit Lists
                  <span className="mt-0.5 block font-normal normal-case text-slate-500">$20–$49/mo scrapers</span>
                </th>
                <th className="w-[26%] px-4 py-4 text-xs font-bold uppercase tracking-wide text-slate-600">
                  Enterprise Bid Boards
                  <span className="mt-0.5 block font-normal normal-case text-slate-500">$2,400–$6,000+/yr contracts</span>
                </th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {COMPARISON_ROWS.map((row) => (
                <tr key={row.feature} className="align-top">
                  <th scope="row" className="px-4 py-3.5 text-xs font-semibold text-slate-900 sm:text-sm">
                    {row.feature}
                  </th>
                  <td className="border-x border-primary-200/80 bg-primary-50/40 px-4 py-3.5 text-xs leading-relaxed text-slate-900 sm:text-sm">
                    <span className="flex items-start gap-2">
                      <CheckCircle2 aria-hidden className="mt-0.5 h-4 w-4 shrink-0 text-emerald-600" />
                      <span className="font-medium">{row.minlane}</span>
                    </span>
                  </td>
                  <td className="px-4 py-3.5 text-xs leading-relaxed text-slate-600 sm:text-sm">
                    <span className="flex items-start gap-2">
                      <AlertTriangle aria-hidden className="mt-0.5 h-4 w-4 shrink-0 text-amber-500" />
                      <span>{row.cheap}</span>
                    </span>
                  </td>
                  <td className="px-4 py-3.5 text-xs leading-relaxed text-slate-600 sm:text-sm">
                    <span className="flex items-start gap-2">
                      <Minus aria-hidden className="mt-0.5 h-4 w-4 shrink-0 text-slate-400" />
                      <span>{row.enterprise}</span>
                    </span>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>

        <div className="mt-5 flex flex-col items-center gap-2 text-center">
          <TrialCta label={`Start Free ${TRIAL_DAYS}-Day Trial (No Credit Card)`} />
          <p className="text-xs text-slate-500">See 5 real Texas commercial projects for your trade in 2 minutes.</p>
        </div>
      </section>

      {/* Fresh From Our Texas Feed This Week */}
      {/* Pricing */}
      <section id="pricing" aria-labelledby="pricing-title" className="scroll-mt-20 pt-8">
        <div className="mx-auto mb-6 max-w-2xl text-center">
          <h2 id="pricing-title" className="text-2xl font-bold text-slate-900 sm:text-3xl">
            Start free every Monday. Upgrade when you&rsquo;re ready to call the GCs.
          </h2>
          <p className="mt-2 text-sm text-slate-600 sm:text-base">
            Simple, transparent pricing for your whole estimating team—no annual contracts, no seat limits.
          </p>
        </div>
        <div className="mx-auto grid max-w-4xl gap-6 md:grid-cols-2">
          {/* Left Card: Free Monday Radar */}
          <div id="free-radar" className="scroll-mt-24 flex flex-col rounded-2xl border border-slate-200 bg-white p-6 shadow-sm sm:p-7">
            <p className="text-xs font-bold uppercase tracking-wide text-slate-600">
              Forever Free · Email Only
            </p>
            <h3 className="mt-2 text-xl font-bold text-slate-900">Texas Weekly Radar</h3>
            <p className="mt-3">
              <span className="text-4xl font-bold tabular-nums text-slate-900">$0</span>
              <span className="text-slate-600"> / month</span>
            </p>
            <p className="mt-1 text-sm text-slate-600">
              Get a pulse on Texas commercial builds in 30 seconds
            </p>
            <ul className="mt-6 flex-1 space-y-2.5 text-sm text-slate-700">
              {FREE_RADAR_FEATURES.map((f) => (
                <li key={f} className="flex gap-2">
                  <BadgeCheck aria-hidden className="h-5 w-5 shrink-0 text-slate-500" /> {f}
                </li>
              ))}
            </ul>
            <div className="mt-6">
              <MondayRadarSignup />
            </div>
          </div>

          {/* Right Card: MinLane Texas Whole Company */}
          <div className="flex flex-col rounded-2xl border-2 border-primary-600 bg-white p-6 shadow-sm sm:p-7">
            <p className="text-xs font-bold uppercase tracking-wide text-primary-700">
              Full Access · All 3 Trades
            </p>
            <h3 className="mt-2 text-xl font-bold text-slate-900">MinLane Texas — Whole Company Access</h3>
            <p className="mt-3">
              <span className="text-4xl font-bold tabular-nums text-slate-900">${PRICE_MONTHLY_USD}</span>
              <span className="text-slate-600"> / month</span>
            </p>
            <p className="mt-1 text-sm text-slate-600">
              After your {TRIAL_DAYS}-day free trial · Month-to-month · Cancel in 1 click
            </p>
            <p className="mt-1.5 inline-flex items-center gap-1.5 rounded-full bg-emerald-50 px-2.5 py-0.5 text-xs font-medium text-emerald-800">
              or ${PRICE_6MO_USD} / {PRICE_6MO_MONTHS} months — save ${PRICE_6MO_SAVINGS_USD} (1 month free)
            </p>
            <ul className="mt-6 flex-1 space-y-2.5 text-sm text-slate-700">
              {PLAN_FEATURES.map((f) => (
                <li key={f} className="flex gap-2">
                  <BadgeCheck aria-hidden className="h-5 w-5 shrink-0 text-emerald-600" /> {f}
                </li>
              ))}
            </ul>
            <div className="mt-6 flex flex-col items-center gap-3">
              <TrialCta label={`Start Free ${TRIAL_DAYS}-Day Trial`} className="w-full" />
            </div>
            <p className="mt-4 border-t border-slate-100 pt-4 text-center text-xs text-slate-500">
              One won commercial finish-out pays for years of MinLane.
            </p>
          </div>
        </div>
        <div className="mx-auto mt-5 flex max-w-4xl flex-wrap items-center justify-between gap-3 rounded-xl border border-sky-200 bg-sky-50/70 px-5 py-3.5 text-sm">
          <p className="text-slate-800">
            <strong className="text-slate-950">Are you a Texas General Contractor or developer?</strong>{" "}
            Post a free MEP bid request on our <strong>GC Quote Desk</strong> — matched to up to 3 vetted commercial subs per trade.
          </p>
          <Link
            href="/rfq"
            className="shrink-0 rounded-lg border border-sky-300 bg-white px-3.5 py-1.5 text-xs font-semibold text-sky-950 hover:bg-sky-100/70"
          >
            Open GC Quote Desk &rarr;
          </Link>
        </div>
      </section>

      {/* FAQ */}
      <section aria-labelledby="faq" className="pt-8">
        <h2 id="faq" className="mb-4 text-2xl font-bold text-slate-900">Questions</h2>
        <div className="divide-y divide-slate-200 rounded-xl border border-slate-200 bg-white">
          {FAQ.map(({ q, a }) => (
            <details key={q} className="group px-5 py-4">
              <summary className="cursor-pointer list-none font-medium text-slate-900 marker:hidden">
                <span className="flex items-center justify-between gap-4">
                  {q}
                  <span aria-hidden className="text-slate-400 transition-transform group-open:rotate-45">+</span>
                </span>
              </summary>
              <p className="mt-2 text-sm text-slate-600">{a}</p>
            </details>
          ))}
        </div>
        <p className="mt-3 flex items-center gap-2 text-xs text-slate-500">
          <ShieldCheck aria-hidden className="h-4 w-4" /> Read our <Link href="/terms" className="underline">Terms</Link>{" "}
          and <Link href="/privacy" className="underline">Privacy Policy</Link>. We never sell personal information.
        </p>
      </section>

      {/* Closing CTA */}
      <section className="my-8 rounded-2xl bg-primary-700 px-6 py-10 text-center text-white sm:px-10">
        <h2 className="text-2xl font-bold sm:text-3xl">
          Find your next Texas commercial job before the bid board gets crowded
        </h2>
        <p className="mx-auto mt-2 max-w-xl text-primary-100">
          {stats && stats.openJobs > 0
            ? `Explore ${stats.openJobs.toLocaleString()} tracked Texas commercial projects free for ${TRIAL_DAYS} days—or start with our free Monday digest.`
            : `Explore tracked Texas commercial projects free for ${TRIAL_DAYS} days—or start with our free Monday digest.`}
        </p>
        <div className="mt-6 flex justify-center">
          <TrialCta tone="light" label={`Start Free ${TRIAL_DAYS}-Day Trial`} />
        </div>
        <p className="mt-3 text-sm text-primary-100">No credit card · No annual contract · Set up in 2 minutes</p>
      </section>

      {/* City/trade SEO links — descriptive anchor text for sitelinks */}
      <section aria-label="Browse leads by city and trade" className="border-t border-slate-200 pt-8">
        <h2 className="mb-4 text-xs font-bold uppercase tracking-wide text-slate-500">
          Browse Texas commercial leads by city
        </h2>
        <div className="grid gap-6 sm:grid-cols-4">
          {CITIES.filter((c) => c.verifiesTradePermits).map((city) => (
            <div key={city.slug}>
              <p className="mb-1.5 text-sm font-semibold text-slate-900">{city.name}</p>
              <ul className="space-y-1">
                {TRADES.map((trade) => (
                  <li key={trade.routeSlug}>
                    <Link href={cityTradePath(city, trade)} className="text-sm text-primary-700 hover:underline">
                      {city.name} commercial {trade.noun} leads
                    </Link>
                  </li>
                ))}
              </ul>
            </div>
          ))}
        </div>
        <div className="mt-5 flex flex-wrap gap-x-6 gap-y-2 border-t border-slate-100 pt-4 text-sm">
          <Link href="/tdlr-project-search" className="text-primary-700 hover:underline">
            TDLR project search — Texas pre-permit filings
          </Link>
          <a href="#pricing" className="text-primary-700 hover:underline">
            View pricing
          </a>
          <Link href="/sign-up" className="text-primary-700 hover:underline">
            Start free {TRIAL_DAYS}-day trial
          </Link>
          <Link href="/rfq" className="text-primary-700 hover:underline">
            GC Quote Desk — post a free bid request
          </Link>
        </div>
      </section>

      <section className="rounded-xl border border-slate-200 bg-white px-5 py-4">
        <p className="text-xs font-semibold uppercase tracking-wider text-slate-400">Also from MinLane</p>
        <a
          href="https://specroute.minlane.com/"
          className="mt-2 inline-block text-sm font-medium text-primary-700 hover:underline"
        >
          SpecRoute by MinLane — DOT &amp; geosynthetic material intelligence
        </a>
      </section>

      <div className="h-20 sm:hidden" aria-hidden />
      <MobileTrialBar />
    </AppShell>
    </>
  );
}
