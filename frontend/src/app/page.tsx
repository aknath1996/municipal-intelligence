import Link from "next/link";
import { AppShell } from "@/components/layout/app-shell";
import { PermitCard } from "@/components/business/permit-card";
import { MOCK_PERMITS } from "@/lib/mock-data";
import { scoreProject } from "@/lib/relevance";

const STEPS = [
  { n: "1", title: "Tell us what you bid on", body: "Pick your trades once: paving, lighting, HVAC, roofing and more." },
  { n: "2", title: "We read the agendas", body: "Planning and zoning packets and permit filings are read for you, every day." },
  { n: "3", title: "You get the ones worth your time", body: "Each project is scored 1 to 10 for you. Only 7+ reaches your inbox at 7:00 AM." },
];

export default function HomePage() {
  const example = MOCK_PERMITS[1];
  const relevance = scoreProject(example, {
    trades: ["COMMERCIAL_PAVING", "EXTERIOR_LIGHTING"],
    minValuationUsd: 250_000,
  });

  return (
    <AppShell showBanner={false}>
      <section className="py-6 text-center sm:py-12">
        <h1 className="mx-auto max-w-3xl text-3xl font-bold tracking-tight text-slate-900 sm:text-5xl">
          Know which commercial projects are coming before your competitors do
        </h1>
        <p className="mx-auto mt-4 max-w-2xl text-lg text-slate-600">
          We read city planning and permit records, rank every project for your trade, and show you the exact
          sentence in the document so you can trust it.
        </p>
        <div className="mt-8 flex flex-col items-center justify-center gap-3 sm:flex-row">
          <Link
            href="/feed"
            className="rounded-lg bg-primary-600 px-6 py-3 font-medium text-white hover:bg-primary-700 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary-600 focus-visible:ring-offset-2"
          >
            See my feed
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
          What a result looks like (sample)
        </h2>
        <PermitCard permit={example} relevance={relevance} />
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
