import { AppShell } from "@/components/layout/app-shell";
import { Onboarding } from "@/components/business/onboarding";
import { getPublicCoverage } from "@/server/public-stats";

export const revalidate = 3600;

export default async function OnboardingPage() {
  const coverage = await getPublicCoverage();
  return (
    <AppShell
      title="Set up your company"
      subtitle="Step 2 of 2: tell us about your business so we can send you the right jobs."
      showBanner={false}
    >
      <Onboarding
        coverage={coverage.map(({ jurisdiction, name, verifies_trade_permits }) => ({
          jurisdiction,
          name,
          verifies_trade_permits,
        }))}
      />
    </AppShell>
  );
}