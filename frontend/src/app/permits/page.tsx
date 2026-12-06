import { AppShell } from "@/components/layout/app-shell";
import { Browse } from "@/components/business/browse";

export default function PermitsPage() {
  return (
    <AppShell title="Browse all leads" subtitle="Search every open job for your trades by address, project name or permit number.">
      <Browse />
    </AppShell>
  );
}
