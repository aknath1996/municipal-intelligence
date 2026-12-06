import { AppShell } from "@/components/layout/app-shell";
import { TodayWorkspace } from "@/components/business/today";

export default function TodayPage() {
  return (
    <AppShell title="Today" subtitle="Your calls, follow-ups and new projects for today. Work each tab down to zero.">
      <TodayWorkspace />
    </AppShell>
  );
}
