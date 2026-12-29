import { PageHeader } from "@/components/admin/PageHeader";
import { SketchEditor } from "@/components/ide/SketchEditor";
import { GpsTestPageContent } from "@/components/gps/GpsTestPageContent";
import { ReceiverSerialMonitor } from "@/components/gps/ReceiverSerialMonitor";

export const dynamic = "force-dynamic";

export default function IdePage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  return (
    <>
      <PageHeader title="IDE" description="Edit Arduino sketches and view live receiver data in Freery." />
      <SketchEditor />
      <ReceiverSerialMonitor />
      <GpsTestPageContent searchParams={searchParams} embedded />
    </>
  );
}
