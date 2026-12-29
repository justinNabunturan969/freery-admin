"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import type { BenchReading } from "@/lib/bench-telemetry";
import { Card, CardHeader } from "@/components/ui/primitives";
import { StatCard } from "@/components/ui/stats";
import { ReceiverMap } from "@/components/gps/ReceiverMap";

type Sample = { id: number; receivedAt: string; reading: BenchReading };
type Connection = "loading" | "unconfigured" | "offline" | "online";

export function BenchLive() {
  const [connection, setConnection] = useState<Connection>("loading");
  const [reading, setReading] = useState<BenchReading | null>(null);
  const [samples, setSamples] = useState<Sample[]>([]);
  const lastPosition = useRef("");
  const nextId = useRef(0);

  useEffect(() => {
    const controller = new AbortController();
    let busy = false;
    async function poll() {
      if (busy) return;
      busy = true;
      try {
        const response = await fetch("/api/admin/gps-test?source=bench", {
          cache: "no-store", signal: controller.signal,
        });
        if (!response.ok) throw new Error("Receiver feed unavailable");
        const body = (await response.json()) as { configured: boolean; reading: BenchReading | null };
        if (controller.signal.aborted) return;
        setConnection(!body.configured ? "unconfigured" : body.reading ? "online" : "offline");
        setReading(body.reading);
        const r = body.reading;
        // The sketch estimates positions after ten seconds or on a weak signal.
        if (r?.hasFix && r.ageSec <= 10 && r.rssi > -105) {
          const position = `${r.lat},${r.lng}`;
          if (position !== lastPosition.current) {
            lastPosition.current = position;
            const sample = {
              id: nextId.current++,
              receivedAt: new Date(Date.now() - r.ageSec * 1000).toISOString(),
              reading: r,
            };
            setSamples((current) => [...current, sample].slice(-1000));
          }
        }
      } catch {
        if (!controller.signal.aborted) {
          setConnection("offline");
          setReading(null);
        }
      } finally {
        busy = false;
      }
    }
    void poll();
    const timer = setInterval(poll, 3000);
    return () => { controller.abort(); clearInterval(timer); };
  }, []);

  const fixes = useMemo(() => samples.map(({ id, reading: r }) => ({
    id, lat: r.lat, lon: r.lng, errorM: null, hdop: null, sats: null,
  })), [samples]);
  const current = reading?.hasFix ? {
    deviceId: "LoRa bench receiver", lat: reading.lat, lon: reading.lng, current: true,
  } : null;
  const estimated = reading && (reading.ageSec > 10 || reading.rssi <= -105);

  function exportCsv() {
    const rows = ["received_at,latitude,longitude,rssi_dbm,snr_db,travelled_m",
      ...samples.map(({ receivedAt, reading: r }) =>
        `${receivedAt},${r.lat},${r.lng},${r.rssi},${r.snr},${r.distanceM}`)];
    const url = URL.createObjectURL(new Blob([rows.join("\n")], { type: "text/csv" }));
    const link = document.createElement("a");
    link.href = url;
    link.download = "lora-bench-session.csv";
    link.click();
    URL.revokeObjectURL(url);
  }

  return (
    <Card className="mb-4">
      <CardHeader title="Live LoRa bench receiver" description="Readings from the standalone ESP32 receiver." />
      <div className="space-y-4 px-5 pb-5 pt-4">
        <p role="status" className="text-sm text-ink-muted">
          {connection === "loading" ? "Connecting to receiver…" :
            connection === "unconfigured" ? "Set BENCH_RECEIVER_URL on the Freery server to connect the receiver." :
              connection === "offline" ? "Receiver unavailable. Check its Wi-Fi connection and server reachability." :
                !reading?.hasFix ? "Receiver connected, waiting for a LoRa GPS packet." :
                  estimated ? "Showing the receiver's estimated position. The last packet is weak or old." :
                    "Receiver connected · live LoRa position"}
        </p>
        {reading?.hasFix && <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
          <StatCard label="Distance travelled" value={reading.distanceM.toFixed(1)} unit="m" />
          <StatCard label="Last packet age" value={reading.ageSec} unit="s" />
          <StatCard label="RSSI" value={reading.rssi} unit="dBm" />
          <StatCard label="SNR" value={reading.snr.toFixed(2)} unit="dB" />
        </div>}
        {current && <p className="text-xs text-ink-muted">Latitude {current.lat.toFixed(6)} · Longitude {current.lon.toFixed(6)}</p>}
        {(current || fixes.length > 0) && <ReceiverMap fixes={fixes} receiver={current} />}
        <div className="flex flex-wrap items-center gap-3 text-xs text-ink-muted">
          <span>{samples.length} positions in this browser session. Export before leaving the page.</span>
          <button type="button" disabled={!samples.length} onClick={exportCsv}
            className="rounded-lg border border-line px-3 py-2 font-semibold disabled:opacity-50">Export session CSV</button>
          <button type="button" disabled={!samples.length} onClick={() => { setSamples([]); lastPosition.current = ""; }}
            className="rounded-lg border border-line px-3 py-2 font-semibold disabled:opacity-50">Clear session</button>
        </div>
      </div>
    </Card>
  );
}
