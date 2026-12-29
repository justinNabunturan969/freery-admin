import { PageHeader } from "@/components/admin/PageHeader";
import { SenderInstaller } from "@/components/admin/SenderInstaller";
import { ReceiverInstaller } from "@/components/admin/ReceiverInstaller";
import { GpsTestPageContent } from "@/components/gps/GpsTestPageContent";
import { ReceiverSerialMonitor } from "@/components/gps/ReceiverSerialMonitor";
import { Card, CardHeader } from "@/components/ui/primitives";

export const dynamic = "force-dynamic";

export default function IdePage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  return (
    <>
      <PageHeader title="IDE" description="Install ESP32 firmware and monitor received GPS data in Freery." />
      <div className="mb-5 grid gap-4 lg:grid-cols-2">
        <Card>
          <CardHeader title="Sender firmware" description="Install the bundled ESP32 sender over USB." />
          <SenderInstaller />
        </Card>
        <Card>
          <CardHeader title="Receiver firmware" description="Install a prepared receiver image over USB." />
          <ReceiverInstaller />
        </Card>
      </div>
      <ReceiverSerialMonitor />
      <GpsTestPageContent searchParams={searchParams} embedded />
    </>
  );
}
