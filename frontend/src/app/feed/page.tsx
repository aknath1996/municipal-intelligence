import { AppShell } from "@/components/layout/app-shell";
import { Feed } from "@/components/business/feed";

export default function FeedPage() {
  return (
    <AppShell title="My Leads" subtitle="Dallas commercial jobs still open for the trades you bid on.">
      <Feed />
    </AppShell>
  );
}
