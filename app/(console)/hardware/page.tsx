import { auth } from "@/lib/auth";
import { getFerries, getGpsLogs, getPortStations, successRate } from "@/lib/queries";
import { Card, CardHeader, Footnote } from "@/components/ui/primitives";
import { Meter, StatCard, StatusPill, formatDateTime, timeAgo } from "@/components/ui/stats";
import { PageHeader } from "@/components/admin/PageHeader";
import { ReceiverNetworkPanel } from "@/components/admin/ReceiverNetworkPanel";
import { BenchDashboardLink } from "@/components/admin/BenchDashboardLink";
import { SenderInstaller } from "@/components/admin/SenderInstaller";
import { ReceiverInstaller } from "@/components/admin/ReceiverInstaller";
import { isMasterAdmin } from "@/lib/mode";

export const dynamic = "force-dynamic";

/**
 * Hardware and system health.
 *
 * The signal strength per ferry, the packet success rate worked out from the
 * sequence numbers, the last packet that arrived and the state of the
 * receiver that forwards the packets to this PC.
 *
 * The master administrator and the station administrator read the same page.
 */
export default async function HardwarePage() {
  const session = await auth();
  const canManageReceiverNetwork = isMasterAdmin(session?.user?.role);
  const [ferries, gpsLogs, receivers] = await Promise.all([
    getFerries(),
    getGpsLogs(50),
    getPortStations({ includeCommands: canManageReceiverNetwork }),
  ]);

  /*
   * The receiver that forwards the packets to this PC.
   *
   * It says so itself, every few seconds, so "online" is a fact and not a
   * hope. A board that has never been heard from is shown as such.
   */
  const receiver = receivers[0] ?? null;
  const seenMinutes = receiver?.lastSeenAt
    ? (Date.now() - new Date(receiver.lastSeenAt).getTime()) / 60000
    : null;
  const receiverOnline = seenMinutes !== null && seenMinutes < 2;
  const receiverLabel = receiver
    ? receiverOnline
      ? "Online"
      : timeAgo(receiver.lastSeenAt)
    : "Not heard from";
  const receiverHint = receiver
    ? receiver.wifiStatus === "connected" && receiver.wifiSsid
      ? `On ${receiver.wifiSsid}. It posts packets to this PC.`
      : "It posts packets to this PC."
    : "The port station has not talked to this PC yet.";

  const lastPacket = ferries
    .map((ferry) => ferry.receivedAt)
    .filter((value): value is string => Boolean(value))
    .sort()
    .at(-1) ?? null;

  const rates = ferries.map((ferry) => successRate(ferry));
  const knownRates = rates.filter((value): value is number => value !== null);
  const averageRate =
    knownRates.length > 0
      ? knownRates.reduce((sum, value) => sum + value, 0) / knownRates.length
      : null;

  const strongest = ferries
    .filter((ferry) => ferry.lastRssi !== null)
    .sort((a, b) => (b.lastRssi ?? -999) - (a.lastRssi ?? -999))[0];

  return (
    <>
      <PageHeader
        title="Hardware"
        description="The state of the radio link and the port station that forwards the packets to this computer."
      />

      <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        <StatCard
          label="Receiver"
          value={receiverLabel}
          tone={receiverOnline ? "brand" : "warn"}
          hint={receiverHint}
        />
        <StatCard
          label="Packet success rate"
          value={averageRate === null ? "no data" : `${Math.round(averageRate * 100)}%`}
          hint="Worked out from the gaps in the sequence numbers."
        />
        <StatCard
          label="Last packet"
          value={lastPacket ? timeAgo(lastPacket) : "never"}
          hint={lastPacket ? formatDateTime(lastPacket) : "No packet has arrived yet"}
        />
        <StatCard
          label="Strongest signal"
          value={strongest?.lastRssi !== null && strongest ? `${strongest.lastRssi} dBm` : "no data"}
          hint={strongest ? `On ${strongest.name}` : "No RSSI has been reported yet"}
        />
      </div>

      <div className="mt-5">
        <Card>
          <CardHeader title="Install receiver firmware" description="Flash a prepared ESP32 receiver image from this browser." />
          <ReceiverInstaller />
        </Card>
      </div>

      <div className="mt-5">
        <Card>
          <CardHeader title="Install sender firmware" description="Flash a classic ESP32 sender directly from this browser." />
          <SenderInstaller />
        </Card>
      </div>

      <div className="mt-5">
        <Card>
          <CardHeader title="Standalone bench sketches" description="Test the supplied sender and receiver directly on two ESP32 boards." />
          <p className="px-5 pt-4 text-sm text-ink-muted">
            Build or upload from PowerShell using <code>hardware/bench.ps1</code>.
            The receiver dashboard opens on the same Wi-Fi network. These sketches
            use a direct LoRa link and do not populate the database-backed live GPS test.
          </p>
          <BenchDashboardLink />
        </Card>
      </div>

      <div className="mt-5">
        <Card>
          <CardHeader
            title="Live GPS and LoRa test"
            description="Test a real ESP32 receiver without a separate HTML file or made-up coordinates."
          />
          <div className="grid gap-4 px-5 py-4 text-sm leading-relaxed text-ink-muted lg:grid-cols-[1fr_auto] lg:items-center">
            <div>
              <p>
                Flash the ferry unit with the bench id, power the port station,
                and open the live test. The receiver appears as soon as the
                port station forwards its first LoRa packet. The map, GPS
                accuracy figures, RSSI and SNR all come from the recorded
                packets — there is no demo feed to switch off.
              </p>
              <p className="mt-2 text-xs text-ink-faint">
                Wi-Fi is set once through the receiver&apos;s setup network, then
                changed from this Hardware page. It is stored on the ESP32, so
                changing a router does not require editing or re-uploading the
                sketch.
              </p>
            </div>
            <a
              href="/gps-test"
              className="inline-flex min-h-[44px] items-center justify-center rounded-xl bg-brand-500 px-4 text-sm font-semibold text-white hover:bg-brand-600"
            >
              Open live hardware test
            </a>
          </div>
          <Footnote>
            Use <code>BENCH_UNIT_ID</code> and <code>BENCH_DEVICE_NAME</code>
            in <code>hardware/port_station/config.h</code> to identify the
            test unit. The operator can mark a known location on the test map
            to measure GPS error and export the resulting CSV or GPX trace.
          </Footnote>
        </Card>
      </div>

      {/*
       * The receiver's network is the head administrator's job. The station
       * administrator sees the state of the board in the card above, and
       * nothing that could change it.
       */}
      {canManageReceiverNetwork ? (
        <div className="mt-5">
          <ReceiverNetworkPanel receivers={receivers} />
        </div>
      ) : null}

      <div className="mt-5 grid gap-4 lg:grid-cols-2">
        {ferries.map((ferry) => {
          const rate = successRate(ferry);
          return (
            <Card key={ferry.id}>
              <CardHeader
                title={ferry.name}
                description={`Sequence ${ferry.firstSeq ?? "-"} to ${ferry.maxSeq ?? "-"}`}
                action={<StatusPill status={ferry.status} />}
              />
              <dl className="grid grid-cols-2 gap-x-4 gap-y-4 px-5 py-4 sm:grid-cols-4">
                <div>
                  <dt className="text-[11px] font-semibold uppercase tracking-[0.08em] text-ink-muted">
                    RSSI
                  </dt>
                  <dd className="mt-1 text-lg font-semibold text-ink-strong">
                    {ferry.lastRssi !== null ? `${ferry.lastRssi} dBm` : "no data"}
                  </dd>
                  <dd className="text-xs text-ink-faint">
                    average {ferry.avgRssi !== null ? `${Math.round(ferry.avgRssi)} dBm` : "-"}
                  </dd>
                </div>
                <div>
                  <dt className="text-[11px] font-semibold uppercase tracking-[0.08em] text-ink-muted">
                    SNR
                  </dt>
                  <dd className="mt-1 text-lg font-semibold text-ink-strong">
                    {ferry.lastSnr !== null ? `${ferry.lastSnr} dB` : "no data"}
                  </dd>
                </div>
                <div>
                  <dt className="text-[11px] font-semibold uppercase tracking-[0.08em] text-ink-muted">
                    Packets
                  </dt>
                  <dd className="mt-1 text-lg font-semibold text-ink-strong">
                    {ferry.packetCount}
                  </dd>
                </div>
                <div>
                  <dt className="text-[11px] font-semibold uppercase tracking-[0.08em] text-ink-muted">
                    Success
                  </dt>
                  <dd className="mt-1 text-lg font-semibold text-ink-strong">
                    {rate === null ? "no data" : `${Math.round(rate * 100)}%`}
                  </dd>
                </div>
              </dl>
              <div className="px-5">
                <Meter
                  value={rate === null ? 0 : Math.round(rate * 100)}
                  max={100}
                  tone={
                    rate === null
                      ? "brand"
                      : rate > 0.95
                        ? "good"
                        : rate > 0.8
                          ? "warn"
                          : "bad"
                  }
                  label={`${ferry.name} packet success rate`}
                />
              </div>
              <Footnote>
                Last packet {timeAgo(ferry.receivedAt)}. A packet that arrives
                with a sequence number that has already been used is ignored.
              </Footnote>
            </Card>
          );
        })}
      </div>

      <div className="mt-4 grid gap-4 lg:grid-cols-2">
        <Card>
          <CardHeader
            title="The ingest endpoint"
            description="Where the port station sends the packets."
          />
          <div className="space-y-3 px-5 py-4 text-sm leading-relaxed text-ink-muted">
            <p>
              The port station posts a JSON packet to{" "}
              <code className="break-words rounded bg-[#eef1f3] px-1.5 py-0.5 text-xs text-ink-strong">
                POST http://&lt;this-pc&gt;:3001/api/ingest
              </code>{" "}
              with the device key in the{" "}
              <code className="break-words rounded bg-[#eef1f3] px-1.5 py-0.5 text-xs text-ink-strong">
                x-device-key
              </code>{" "}
              header.
            </p>
            <p>
              The key is the <code className="text-xs">DEVICE_API_KEY</code>{" "}
              value in the environment file on this PC. It is never sent to a
              browser and never written to the database.
            </p>
            <p className="text-xs text-ink-faint">
              A wrong or missing key is answered with 401. A packet that fails
              validation is answered with 400. A repeat of a sequence number
              is ignored and answered with 200.
            </p>
          </div>
        </Card>

        <Card>
          <CardHeader
            title="Recent packets"
            description="The last GPS packets the port station sent."
          />
          {gpsLogs.length === 0 ? (
            <p className="px-5 py-8 text-sm text-ink-muted">No packets yet.</p>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full min-w-[520px] border-collapse text-sm">
                <thead>
                  <tr className="border-b border-line text-left text-xs uppercase tracking-[0.08em] text-ink-muted">
                    <th scope="col" className="px-4 py-3 font-semibold">Ferry</th>
                    <th scope="col" className="px-4 py-3 font-semibold">Seq</th>
                    <th scope="col" className="px-4 py-3 font-semibold">RSSI</th>
                    <th scope="col" className="px-4 py-3 font-semibold">SNR</th>
                    <th scope="col" className="px-4 py-3 font-semibold">Received</th>
                  </tr>
                </thead>
                <tbody>
                  {gpsLogs.slice(0, 12).map((log) => (
                    <tr key={log.id} className="border-b border-line last:border-0">
                      <td className="px-4 py-3 font-medium text-ink-strong">
                        {log.ferryName}
                      </td>
                      <td className="px-4 py-3 text-ink-muted">{log.seq}</td>
                      <td className="px-4 py-3 text-ink-muted">
                        {log.rssi !== null ? `${log.rssi} dBm` : "-"}
                      </td>
                      <td className="px-4 py-3 text-ink-muted">
                        {log.snr !== null ? `${log.snr} dB` : "-"}
                      </td>
                      <td className="px-4 py-3 text-ink-muted">
                        {timeAgo(log.receivedAt)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
          <Footnote>
            These numbers come from the recorded packets until the port station
            is running.
          </Footnote>
        </Card>
      </div>
    </>
  );
}
