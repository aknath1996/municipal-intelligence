import Link from "next/link";
import { AppShell } from "@/components/layout/app-shell";
import { RfqForm } from "@/components/rfq/rfq-form";
import { PRICE_MONTHLY_USD } from "@/lib/legal";

export const metadata = {
  title: "GC Quote Desk — Request Texas Commercial MEP Bids | MinLane",
  description:
    "For Texas General Contractors, developers, and property managers: submit a 60-second commercial HVAC, electrical, or plumbing bid request. Privately routed to 1–3 vetted licensed contractors.",
};

export default function RfqPage() {
  return (
    <AppShell>
      <div className="mx-auto max-w-3xl space-y-6">
        <header className="space-y-2">
          <p className="text-xs font-bold uppercase tracking-wider text-primary-700">
            GC Quote Desk · For Texas General Contractors, Developers &amp; Property Managers (Free)
          </p>
          <h1 className="text-3xl font-extrabold tracking-tight text-slate-950">
            Request commercial HVAC, electrical &amp; plumbing bids
          </h1>
          <p className="text-sm leading-relaxed text-slate-600">
            Need reliable commercial MEP bids in Dallas, Fort Worth, Austin, Houston, San Antonio, or El Paso? Submit
            your project scope below — we route your request privately to 1–3 vetted, licensed Texas commercial
            contractors (never blasted to 50 subs on a crowded bid board).
          </p>
        </header>

        <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-amber-200 bg-amber-50/70 px-4 py-3 text-xs text-amber-950">
          <p className="max-w-xl leading-relaxed">
            <strong>Are you a Commercial HVAC, Electrical, or Plumbing Contractor?</strong> This form is for{" "}
            <strong>GCs &amp; project owners requesting bids</strong>. Active ${PRICE_MONTHLY_USD}/mo MinLane
            subscribers can opt into our vetted Partner Network to <em>receive</em> routed GC bid requests directly in
            their workspace.
          </p>
          <div className="flex flex-wrap items-center gap-2">
            <a
              href="mailto:hello@minlane.com?subject=MinLane%20MEP%20Partner%20Network%20Opt-In"
              className="rounded-lg bg-slate-900 px-3 py-1.5 font-semibold text-white hover:bg-slate-800"
            >
              Join Contractor Network
            </a>
            <Link
              href="/feed"
              className="rounded-lg border border-amber-300 bg-white px-3 py-1.5 font-semibold text-amber-950 hover:bg-amber-50"
            >
              Contractor Workspace &rarr;
            </Link>
          </div>
        </div>

        <RfqForm />
      </div>
    </AppShell>
  );
}
