import Link from "next/link";
import { BadgeCheck, Building2, CheckCircle2, Clock, FileSearch, Mail, MapPin, MapPinned, Phone, ShieldCheck, Sparkles, UserCheck, Zap } from "lucide-react";
import { AppShell } from "@/components/layout/app-shell";
import { MobileTrialBar, TrialCta } from "@/components/marketing/trial-cta";
import { formatDate } from "@/lib/format";
import { PRICE_MONTHLY_USD, TRIAL_DAYS } from "@/lib/legal";
import { getPublicCoverage, getPublicStats, PublicCity, PublicStats } from "@/server/public-stats";

// Live, aggregate-only numbers; refreshed at most hourly.
export const revalidate = 3600;

const REASSURANCE = ["No credit card", "No annual contract", "Set up in 2 minutes"];

const STEPS = [
  {
    title: "Pick your trades & cities",
    body: "Set up your company in 2 minutes for commercial HVAC, electrical, or plumbing across 8 DFW cities.",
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
    title: "Zero denied or dead permit junk",
    body: "We verify official city statuses and strip out void, denied, expired, Pending CO, and completed permits before they ever reach your call list.",
  },
  {
    icon: MapPinned,
    title: "5-call Today workflow + 7 AM digest",
    body: "No 3,000-row spreadsheets. Clear your top 5 calls from your phone, jot a 1-line call note, and let Follow up bring warm bids back automatically.",
  },
];

const WHY_SWITCH = [
  {
    title: "No $2,400+ Annual Lock-In",
    body: "Competitors force full-year upfront commitments. MinLane is strictly month-to-month—pause or cancel in one click during slow seasons.",
  },
  {
    title: "Unadvertised Finish-Outs",
    body: "Public bid boards pit 30+ subs against each other on the same blueprint. We flag private tenant finish-outs ($100K–$2M) the moment they register so you can negotiate directly.",
  },
  {
    title: "15-Minute Morning Routine",
    body: "Skip 3,000-row spreadsheets. Clear your 5 highest-scoring calls over coffee before 8:00 AM and get back to running jobs.",
  },
];

const PLAN_FEATURES = [
  "Commercial HVAC, electrical & plumbing leads across 8 DFW cities",
  "Verified city statuses — denied, expired & finished jobs filtered out",
  "Contact Path with GCs, permit applicants, TDLR design firms & direct record links",
  "Finishable Today queue, 1-line call notes & 7:00 AM daily email digest",
  "Search by GC/company name, address, job size, or interactive map",
  "Your whole estimating team on one company account",
];

function joinNames(names: string[]): string {
  if (names.length <= 1) return names[0] ?? "";
  return `${names.slice(0, -1).join(", ")} and ${names[names.length - 1]}`;
}

const faq = (coverage: PublicCity[]) => {
  const withTradeRecords = coverage.filter((c) => c.verifies_trade_permits).map((c) => c.name);
  const withoutTradeRecords = coverage.filter((c) => !c.verifies_trade_permits).map((c) => c.name);
  return [
  {
    q: "Where does the data come from?",
    a: "We use public building permit records (from the appraisal district for Collin County cities) and project registrations from the Texas Department of Licensing and Regulation (TDLR). We match records by address. Where separate trade records are available, we flag projects with no matching permit in the records we check.",
  },
  {
    q: "Is this allowed?",
    a: "Yes. These are public government records, and selling organized access to them is a long-established business model in construction (similar to Dodge or ConstructConnect). We use official data feeds, access them politely, and focus on commercial projects and businesses.",
  },
  {
    q: "How fresh are the leads?",
    a: "Timing varies by source. Each lead shows the public-record date separately from when it reached your feed, so an older filing doesn't look like a new project.",
  },
  {
    q: "Which trades and areas do you cover?",
    a: `Commercial HVAC, electrical and plumbing jobs for projects of $100K+ or 2,500+ sq ft.${
      withTradeRecords.length
        ? ` In ${joinNames(withTradeRecords)}, we check for separate trade permits. No match in the records doesn't mean the job is open for bids.`
        : ""
    }${
      withoutTradeRecords.length
        ? ` For ${joinNames(withoutTradeRecords)}, our data sources show commercial building permits but not separate HVAC, electrical or plumbing permits. These projects are worth checking, but you'll need to confirm whether your trade is still needed.`
        : ""
    } We add DFW cities as their public permit data allows, and they're included in your plan.`,
  },
  {
    q: "Do I need a credit card for the trial?",
    a: `No. Your ${TRIAL_DAYS}-day trial starts as soon as you set up your company, with no card required.`,
  },
  {
    q: "What happens when the trial ends?",
    a: `To keep your leads, subscribe for $${PRICE_MONTHLY_USD}/month. We never charge you without asking; if you don't subscribe, your access simply pauses.`,
  },
  {
    q: "Can I cancel?",
    a: "Anytime. There are no contracts, and you keep access until the end of the period you paid for.",
  },
  ];
};

function compactUsd(value: number): string {
  if (value >= 1_000_000_000) return `$${(value / 1_000_000_000).toFixed(1)}B`;
  if (value >= 1_000_000) return `$${Math.round(value / 1_000_000)}M`;
  return `$${Math.round(value).toLocaleString()}`;
}

function Reassurance({ center = true }: { center?: boolean }) {
  return (
    <ul className={`flex flex-wrap gap-x-5 gap-y-1 text-sm text-slate-600 ${center ? "justify-center" : ""}`}>
      {REASSURANCE.map((item) => (
        <li key={item} className="inline-flex items-center gap-1.5">
          <CheckCircle2 aria-hidden className="h-4 w-4 text-emerald-600" /> {item}
        </li>
      ))}
    </ul>
  );
}

function LiveStats({ stats, coverage }: { stats: PublicStats; coverage: PublicCity[] }) {
  const items = [
    { value: stats.openJobs.toLocaleString(), label: "tracked DFW commercial projects" },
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
            {coverage.map((c) => (
              <li
                key={c.jurisdiction}
                className="inline-flex items-center gap-1.5 rounded-full bg-slate-100 px-3 py-1 text-sm text-slate-700"
              >
                <MapPinned aria-hidden className="h-3.5 w-3.5 text-primary-600" />
                <span className="font-medium">{c.name}</span>
                <span className="tabular-nums text-slate-500">{c.openJobs.toLocaleString()} tracked</span>
              </li>
            ))}
          </ul>
          <div className="mt-4 rounded-xl border border-sky-200 bg-sky-50/70 px-4 py-3 text-left text-sm text-slate-800">
            <p>
              <strong className="text-sky-950">Suburban Growth Advantage:</strong> While Dallas and Fort Worth show
              separate trade permits, fast-growing Collin and Tarrant suburbs (Plano, Frisco, McKinney, Allen,
              Arlington, and Richardson) do not publish separate MEP trade permits online. Most lead tools miss these
              jobs—giving you a head start on booming North Texas commercial builds.
            </p>
          </div>
        </>
      )}
      <p className="mt-4 text-center text-xs text-slate-500">
        HVAC {stats.hvacJobs.toLocaleString()} · Electrical {stats.electricalJobs.toLocaleString()} · Plumbing{" "}
        {stats.plumbingJobs.toLocaleString()} tracked projects by trade
        {stats.dataAsOf && ` · Latest import: ${formatDate(stats.dataAsOf)}`}
      </p>
    </section>
  );
}

function SampleHeroLeadCard() {
  return (
    <article className="rounded-xl border border-slate-200 bg-white shadow-sm">
      <div className="divide-y divide-slate-100 p-4 sm:p-6">
        <div className="space-y-3 pb-4">
          <div className="flex flex-wrap items-start justify-between gap-4">
            <div className="min-w-0 flex-1">
              <div className="flex flex-wrap items-center gap-2">
                <span className="inline-flex items-center gap-1 rounded-full bg-sky-100 px-2.5 py-0.5 text-[11px] font-bold uppercase tracking-wide text-sky-900">
                  <Sparkles aria-hidden className="h-3 w-3" /> Early Bid Window · TDLR Filing
                </span>
                <span className="rounded-full bg-slate-100 px-2.5 py-0.5 text-[11px] font-semibold tabular-nums text-slate-700">
                  Score 92
                </span>
              </div>
              <h3 className="mt-2 text-lg font-bold leading-snug text-slate-900 sm:text-xl">
                Restaurant Tenant Finish-Out — Legacy West
              </h3>
              <p className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-sm text-slate-600">
                <span className="inline-flex items-center gap-1">
                  <MapPin aria-hidden className="h-3.5 w-3.5 shrink-0" /> Plano, TX 75024
                </span>
                <span aria-hidden>·</span>
                <span className="font-medium text-slate-800">8,200 sq ft</span>
              </p>
            </div>
            <div className="shrink-0 text-right">
              <p className="text-xl font-bold tabular-nums text-slate-900 sm:text-2xl">$1.4M</p>
              <p className="text-[11px] uppercase tracking-wide text-slate-500">Project value</p>
            </div>
          </div>

          <div className="rounded-lg border border-emerald-200 bg-emerald-50 px-3.5 py-2.5 text-sm text-emerald-950">
            <p>
              <strong>Call first:</strong> Registered with TDLR 4 days ago (pre-permit stage). Bids are typically open
              before the city building permit is issued.
            </p>
          </div>
        </div>

        <section aria-label="Enriched Contact Path" className="py-4 text-sm">
          <div className="flex flex-wrap items-baseline justify-between gap-x-2">
            <p className="font-semibold text-slate-900">Enriched Contact Path</p>
            <span className="text-xs font-medium text-emerald-700">Verified business contact</span>
          </div>
          <dl className="mt-2.5 grid gap-2.5 sm:grid-cols-2">
            <div className="flex items-start gap-2 rounded-lg bg-slate-50 px-3 py-2">
              <Building2 aria-hidden className="mt-0.5 h-4 w-4 shrink-0 text-slate-500" />
              <div>
                <dt className="text-[11px] uppercase tracking-wide text-slate-500">General Contractor</dt>
                <dd className="font-medium text-slate-900">Lone Star Retail Builders LLC</dd>
              </div>
            </div>
            <div className="flex items-start gap-2 rounded-lg bg-slate-50 px-3 py-2">
              <UserCheck aria-hidden className="mt-0.5 h-4 w-4 shrink-0 text-slate-500" />
              <div>
                <dt className="text-[11px] uppercase tracking-wide text-slate-500">Verified Contact</dt>
                <dd className="font-medium text-slate-900">Marcus Vance, Chief Estimator</dd>
              </div>
            </div>
            <div className="flex items-start gap-2 rounded-lg bg-slate-50 px-3 py-2">
              <Phone aria-hidden className="mt-0.5 h-4 w-4 shrink-0 text-emerald-600" />
              <div>
                <dt className="text-[11px] uppercase tracking-wide text-slate-500">Direct Phone</dt>
                <dd className="font-semibold text-emerald-700">
                  (469) 555-0148 <span className="font-normal text-slate-500">(Google Verified)</span>
                </dd>
              </div>
            </div>
            <div className="flex items-start gap-2 rounded-lg bg-slate-50 px-3 py-2">
              <Mail aria-hidden className="mt-0.5 h-4 w-4 shrink-0 text-primary-600" />
              <div className="min-w-0">
                <dt className="text-[11px] uppercase tracking-wide text-slate-500">Direct Email</dt>
                <dd className="truncate font-semibold text-primary-700">
                  mvance@lonestarretailbuilders.com <span className="font-normal text-slate-500">(Verified)</span>
                </dd>
              </div>
            </div>
          </dl>
        </section>

        <section aria-label="Trade gap and scope" className="space-y-1.5 py-4 text-sm">
          <div className="flex flex-wrap items-center gap-2">
            <span className="rounded-full bg-amber-100 px-2.5 py-0.5 text-xs font-semibold text-amber-900">
              No HVAC or Plumbing permits pulled yet
            </span>
          </div>
          <p className="text-slate-700">
            <strong className="text-slate-900">Scope:</strong> New commercial kitchen hood, RTU replacement, and grease
            trap plumbing.
          </p>
        </section>

        <section aria-label="Pre-built call opener" className="pt-4 text-sm">
          <p className="text-xs font-semibold uppercase tracking-wide text-slate-500">Pre-Built Call Opener</p>
          <blockquote className="mt-1.5 rounded-lg border border-slate-200 bg-slate-50 px-3.5 py-2.5 text-slate-800">
            &ldquo;Hi Marcus, this is [Your Name] with [Your Company]. I saw the TDLR filing this week for the 8,200 sq
            ft restaurant finish-out at Legacy West. Are you still taking HVAC and plumbing numbers for that
            project?&rdquo;
          </blockquote>
        </section>
      </div>
    </article>
  );
}

export default async function HomePage() {
  const [stats, coverage] = await Promise.all([getPublicStats(), getPublicCoverage()]);
  const FAQ = faq(coverage);

  return (
    <AppShell showBanner={false}>
      {/* Hero */}
      <section className="pb-4 pt-6 text-center sm:pt-12">
        <p className="mx-auto mb-4 inline-flex items-center gap-2 rounded-full bg-primary-50 px-3 py-1 text-sm font-medium text-primary-800 ring-1 ring-primary-200">
          <Zap aria-hidden className="h-4 w-4" /> For DFW commercial HVAC, electrical, and plumbing contractors
        </p>
        <h1 className="mx-auto max-w-3xl text-4xl font-bold tracking-tight text-slate-900 sm:text-5xl">
          Catch unadvertised DFW commercial jobs before 40 subs bid on them
        </h1>
        <p className="mx-auto mt-4 max-w-2xl text-lg text-slate-600">
          We monitor early TDLR filings and city permits across 8 DFW cities, strip out dead records, and send your top
          5 GC calls—with verified estimator contacts—every morning at 7:00 AM.
        </p>
        <div className="mt-8 flex flex-col items-center justify-center gap-3 sm:flex-row">
          <TrialCta label="Start free 14-day trial" />
          <a href="#sample" className="rounded-lg px-5 py-3 font-medium text-primary-700 hover:bg-primary-50">
            See a sample lead
          </a>
        </div>
        <div className="mt-4">
          <Reassurance />
        </div>
      </section>

      {stats && stats.openJobs > 0 && <LiveStats stats={stats} coverage={coverage} />}

      {/* Product proof */}
      <section id="sample" aria-labelledby="sample-title" className="scroll-mt-20 space-y-3 pt-6">
        <h2 id="sample-title" className="text-sm font-medium uppercase tracking-wide text-slate-500">
          What a lead looks like (fictional sample)
        </h2>
        <SampleHeroLeadCard />
      </section>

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

      {/* Why Switch */}
      <section aria-labelledby="why-switch" className="pt-8">
        <h2 id="why-switch" className="mb-4 text-2xl font-bold text-slate-900">
          Why switch from annual-contract bid boards
        </h2>
        <div className="grid gap-4 sm:grid-cols-3">
          {WHY_SWITCH.map(({ title, body }) => (
            <div key={title} className="rounded-xl border border-primary-200 bg-primary-50/40 p-5">
              <h3 className="font-semibold text-slate-900">{title}</h3>
              <p className="mt-1.5 text-sm text-slate-700">{body}</p>
            </div>
          ))}
        </div>
      </section>

      {/* Pricing */}
      <section id="pricing" aria-labelledby="pricing-title" className="scroll-mt-20 pt-8">
        <h2 id="pricing-title" className="mb-4 text-center text-2xl font-bold text-slate-900">
          One simple plan
        </h2>
        <div className="mx-auto max-w-md rounded-2xl border-2 border-primary-600 bg-white p-6 shadow-sm sm:p-8">
          <p className="text-center text-sm font-semibold uppercase tracking-wide text-primary-700">MinLane DFW</p>
          <p className="mt-2 text-center">
            <span className="text-5xl font-bold tabular-nums text-slate-900">${PRICE_MONTHLY_USD}</span>
            <span className="text-slate-600"> / month</span>
          </p>
          <p className="mt-1 text-center text-sm text-slate-600">
            after your {TRIAL_DAYS}-day free trial · one company, your whole team
          </p>
          <ul className="mt-6 space-y-2 text-sm text-slate-700">
            {PLAN_FEATURES.map((f) => (
              <li key={f} className="flex gap-2">
                <BadgeCheck aria-hidden className="h-5 w-5 shrink-0 text-emerald-600" /> {f}
              </li>
            ))}
          </ul>
          <div className="mt-6 flex flex-col items-center gap-3">
            <TrialCta className="w-full" />
            <p className="text-xs text-slate-500">No credit card for the trial. Cancel anytime.</p>
          </div>
          <p className="mt-4 border-t border-slate-100 pt-4 text-center text-xs text-slate-500">
            One won commercial job can pay for years of MinLane.
          </p>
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
        <h2 className="text-2xl font-bold sm:text-3xl">Find your next call</h2>
        <p className="mx-auto mt-2 max-w-xl text-primary-100">
          {stats && stats.openJobs > 0
            ? `Explore ${stats.openJobs.toLocaleString()} tracked DFW commercial projects and see which ones fit your trade.`
            : "Explore DFW commercial projects and see which ones fit your trade."}
        </p>
        <div className="mt-6 flex justify-center">
          <TrialCta tone="light" />
        </div>
        <p className="mt-3 text-sm text-primary-100">No credit card · Cancel anytime · Set up in 2 minutes</p>
      </section>

      <div className="h-20 sm:hidden" aria-hidden />
      <MobileTrialBar />
    </AppShell>
  );
}
