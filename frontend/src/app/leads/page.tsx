import { AppShell } from "@/components/layout/app-shell";
import { LeadsWorkspace } from "@/components/business/leads-workspace";

export default function AllLeadsPage() {
  return (
    <AppShell title="All leads" subtitle="Every open Texas job for your trades, with filters, the map and your saved and worked jobs.">
      <LeadsWorkspace />
    </AppShell>
  );
}
