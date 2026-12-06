import Link from "next/link";
import { AppShell } from "@/components/layout/app-shell";
import { LeadCard } from "@/components/business/lead-card";
import { SAMPLE_LEADS } from "@/lib/sample-data";

const STEPS = [
  {
    n: "1",
    title: "Tell us what you bid on",
    body: "HVAC, electrical or plumbing. We watch Dallas commercial jobs of $100K and up.",
  },
  {
    n: "2",
    title: "We watch the public records daily",
    body: "City of Dallas building permits and Texas TDLR project registrations, matched by address.",
  },
  {
    n: "3",
    title: "You see jobs still open for your trade",
    body: "A building is registered or permitted, but no permit for your trade is filed yet. Every lead links to the public record.",
  },
];

export default function HomePage() {
  return (
    <AppShell showBanner={false}>
      <section className="py-6 text-center sm:py-12">
        <h1 className="mx-auto max-w-3xl text-3xl font-bold tracking-tight text-slate-900 sm:text-5xl">
          Find commercial jobs that still need your trade
        </h1>
        <p className="mx-auto mt-4 max-w-2xl text-lg text-slate-600">
          We match Dallas building permits with state project registrations and flag every job where no HVAC,
          electrical or plumbing permit has been filed yet, ranked so the best ones come first.
        </p>
        <div className="mt-8 flex flex-col items-center justify-center gap-3 sm:flex-row">
          <Link
            href="/feed"
            className="rounded-lg bg-primary-600 px-6 py-3 font-medium text-white hover:bg-primary-700 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary-600 focus-visible:ring-offset-2"
          >
            See my leads
          </Link>
          <Link
            href="/digest"
            className="rounded-lg px-6 py-3 font-medium text-primary-700 hover:bg-primary-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary-600"
          >
            Preview the 7:00 AM email
          </Link>
        </div>
      </section>

      <section aria-labelledby="example" className="space-y-3">
        <h2 id="example" className="text-sm font-medium uppercase tracking-wide text-slate-500">
          What a lead looks like (fictional sample)
        </h2>
        <LeadCard lead={SAMPLE_LEADS[1]} />
      </section>

      <section aria-labelledby="how" className="py-6">
        <h2 id="how" className="mb-4 text-xl font-semibold text-slate-900">
          How it works
        </h2>
        <ol className="grid gap-4 sm:grid-cols-3">
          {STEPS.map((s) => (
            <li key={s.n} className="rounded-xl border border-slate-200 bg-white p-5">
              <span className="mb-3 flex h-8 w-8 items-center justify-center rounded-full bg-primary-100 font-bold text-primary-800">
                {s.n}
              </span>
              <h3 className="font-semibold text-slate-900">{s.title}</h3>
              <p className="mt-1 text-sm text-slate-600">{s.body}</p>
            </li>
          ))}
        </ol>
      </section>
    </AppShell>
  );
}
