import { AppShell } from "@/components/layout/app-shell";
import { Onboarding } from "@/components/business/onboarding";

export default function OnboardingPage() {
  return (
    <AppShell
      title="Set up your company"
      subtitle="Step 2 of 2: tell us about your business so we can send you the right jobs."
      showBanner={false}
    >
      <Onboarding />
    </AppShell>
  );
}
