import { AppShell } from "@/components/layout/app-shell";
import { Onboarding } from "@/components/business/onboarding";

export default function OnboardingPage() {
  return (
    <AppShell title="Set up your company" subtitle="Business details for your MinLane account." showBanner={false}>
      <Onboarding />
    </AppShell>
  );
}
