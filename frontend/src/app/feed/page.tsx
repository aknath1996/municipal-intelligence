import { AppShell } from "@/components/layout/app-shell";
import { LeadsWorkspace } from "@/components/business/leads-workspace";

export default function FeedPage() {
  return (
    <AppShell title="My Leads" subtitle="Dallas commercial jobs still open for your trades. Work them like an inbox.">
      <LeadsWorkspace />
    </AppShell>
  );
}