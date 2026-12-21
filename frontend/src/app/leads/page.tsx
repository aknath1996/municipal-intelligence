import Link from "next/link";
import { AppShell } from "@/components/layout/app-shell";
import { LeadsWorkspace } from "@/components/business/leads-workspace";

export default function AllLeadsPage() {
  return (
    <AppShell title="Leads" subtitle="Every open Texas job for your trades, with filters, map, and your worked pipeline.">
      <div className="mb-4 inline-flex rounded-lg border border-slate-200 bg-slate-100 p-1 text-xs font-semibold">
        <span className="rounded-md bg-white px-3 py-1.5 text-slate-900 shadow-sm">List &amp; Map</span>
        <Link href="/pipeline" className="rounded-md px-3 py-1.5 text-slate-600 hover:text-slate-900">
          Pipeline Board
        </Link>
      </div>
      <LeadsWorkspace />
    </AppShell>
  );
}
