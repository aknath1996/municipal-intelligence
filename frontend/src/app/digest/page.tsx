import { AppShell } from "@/components/layout/app-shell";
import { DigestPreview } from "@/components/business/digest-preview";

export default function DigestPage() {
  return (
    <AppShell
      title="Daily digest"
      subtitle="The email you would get at 7:00 AM. Only projects scoring 7+ for your trades are included."
    >
      <DigestPreview />
    </AppShell>
  );
}
