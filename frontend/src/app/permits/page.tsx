import { DashboardLayout } from '@/components/layout/dashboard-layout';
import { PermitBrowser } from '@/components/business/permit-browser';

export default function PermitsPage() {
  return (
    <DashboardLayout>
      <PermitBrowser />
    </DashboardLayout>
  );
}
