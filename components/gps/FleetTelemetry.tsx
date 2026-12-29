"use client";

import { useState } from "react";
import { PositionMap } from "@/components/gps/PositionMap";
import { StatCard } from "@/components/ui/stats";
import { ageSeconds, describeAge, freshnessOf, type FerryTelemetry, type PreviewFerry } from "@/lib/preview";

export function FleetTelemetry({ ferries, telemetry }: { ferries: PreviewFerry[]; telemetry: FerryTelemetry[] }) {
  const [selected, setSelected] = useState<number | null>(null);
  const latest = telemetry.reduce<FerryTelemetry | null>((best, item) =>
    !best || Date.parse(item.receivedAt) > Date.parse(best.receivedAt) ? item : best, null);
  const reading = telemetry.find((item) => item.ferryId === selected) ?? latest;
  const name = ferries.find((ferry) => ferry.id === reading?.ferryId)?.name;
  const freshness = reading ? freshnessOf(reading.receivedAt) : "unknown";
  return (
    <section className="mt-5 space-y-3 border-t border-line pt-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h3 className="font-semibold text-ink-strong">Recorded ferry telemetry</h3>
          <p className="text-xs text-ink-muted">Latest stored ferry GPS packet and radio readings.</p>
        </div>
        {reading && <label className="text-sm text-ink-muted">Ferry{" "}
          <select className="rounded-lg border border-line bg-white px-2 py-1" value={reading.ferryId}
            onChange={(event) => setSelected(Number(event.target.value))}>
            {telemetry.map((item) => <option key={item.ferryId} value={item.ferryId}>
              {ferries.find((ferry) => ferry.id === item.ferryId)?.name ?? `Ferry ${item.ferryId}`}
            </option>)}
          </select>
        </label>}
      </div>
      {!reading ? <p className="text-sm text-ink-muted">No ferry GPS packets have been recorded.</p> : <>
        <p className="text-sm text-ink-muted">
          {name ?? `Ferry ${reading.ferryId}`} · {freshness === "live" ? "Recent packet" : "Last known position"} · {describeAge(ageSeconds(reading.receivedAt))}
        </p>
        <time className="block text-xs text-ink-muted" dateTime={reading.receivedAt}>
          Received {reading.receivedAt.replace("T", " ").replace("Z", " UTC")}
        </time>
        <PositionMap lat={reading.lat} lon={reading.lon} />
        <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
          <StatCard label="Latitude" value={reading.lat.toFixed(6)} />
          <StatCard label="Longitude" value={reading.lon.toFixed(6)} />
          <StatCard label="Speed" value={reading.speed.toFixed(1)} unit="km/h" />
          <StatCard label="Packet sequence" value={reading.seq} />
          <StatCard label="RSSI" value={reading.rssi ?? "—"} unit={reading.rssi === null ? undefined : "dBm"} />
          <StatCard label="SNR" value={reading.snr ?? "—"} unit={reading.snr === null ? undefined : "dB"} />
          <StatCard label="HDOP" value={reading.hdop ?? "—"} />
          <StatCard label="Satellites" value={reading.sats ?? "—"} />
        </div>
      </>}
    </section>
  );
}
