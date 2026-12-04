import { AppShell } from "@/components/layout/app-shell";
import { Browse } from "@/components/business/browse";

export default function PermitsPage() {
  return (
    <AppShell title="Browse all projects" subtitle="Search every record we have extracted.">
      <Browse />
    </AppShell>
  );
}
