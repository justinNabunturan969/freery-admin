import { PageHeader } from "@/components/admin/PageHeader";
import { HardwareDashboard } from "@/components/hardware/HardwareDashboard";

export default function HardwareTestPage() {
  return (
    <>
      <PageHeader title="Hardware test" description="Open the receiver dashboard here using its URL." />
      <HardwareDashboard />
    </>
  );
}
