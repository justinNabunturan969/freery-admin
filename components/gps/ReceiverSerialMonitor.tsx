"use client";

import { useEffect, useRef, useState } from "react";
import { Card, CardHeader } from "@/components/ui/primitives";
import { StatCard } from "@/components/ui/stats";
import { ReceiverMap, type MapFix } from "@/components/gps/ReceiverMap";
import { haversineMetres } from "@/lib/geo";
import { parseReceiverLine, type ReceiverReading } from "@/lib/receiver-serial";

type SerialPortHandle = {
  readable: ReadableStream<Uint8Array> | null;
  open: (options: { baudRate: number }) => Promise<void>;
  close: () => Promise<void>;
};
type BrowserSerial = { requestPort: () => Promise<SerialPortHandle> };

export function ReceiverSerialMonitor() {
  const reader = useRef<ReadableStreamDefaultReader<Uint8Array> | null>(null);
  const active = useRef(false);
  const mounted = useRef(false);
  const opening = useRef(false);
  const previous = useRef<ReceiverReading | null>(null);
  const [connected, setConnected] = useState(false);
  const [connecting, setConnecting] = useState(false);
  const [message, setMessage] = useState("");
  const [reading, setReading] = useState<ReceiverReading | null>(null);
  const [fixes, setFixes] = useState<MapFix[]>([]);
  const [distance, setDistance] = useState(0);
  const [receivedAt, setReceivedAt] = useState(0);
  const [now, setNow] = useState(0);

  useEffect(() => {
    mounted.current = true;
    const timer = setInterval(() => setNow(Date.now()), 1000);
    return () => { mounted.current = false; clearInterval(timer); active.current = false; void reader.current?.cancel().catch(() => {}); };
  }, []);

  async function connect() {
    if (opening.current || active.current) return;
    const serial = (navigator as Navigator & { serial?: BrowserSerial }).serial;
    if (!serial) { setMessage("Web Serial is unavailable. Use a supported desktop browser on HTTPS."); return; }
    opening.current = true;
    setConnecting(true);
    let port: SerialPortHandle | null = null;
    let opened = false;
    try {
      port = await serial.requestPort();
      if (!mounted.current) return;
      await port.open({ baudRate: 115200 });
      opened = true;
      if (!mounted.current) return;
      if (!port.readable) throw new Error("No serial stream");
      const streamReader = port.readable.getReader();
      reader.current = streamReader;
      active.current = true;
      opening.current = false;
      setConnecting(false);
      setConnected(true);
      setMessage("Connected. Waiting for receiver GPS lines.");
      const decoder = new TextDecoder();
      let buffer = "";
      try {
        while (active.current) {
          const { value, done } = await streamReader.read();
          if (done) break;
          buffer += decoder.decode(value, { stream: true });
          const lines = buffer.split(/\r?\n/);
          buffer = lines.pop() ?? "";
          if (buffer.length > 8192) buffer = "";
          for (const line of lines) {
            const next = parseReceiverLine(line);
            if (!next) continue;
            const last = previous.current;
            const step = last ? haversineMetres(last, next) : 0;
            previous.current = next;
            setReading(next);
            setReceivedAt(Date.now());
            setNow(Date.now());
            setMessage("Receiving GPS lines over USB.");
            if (step >= 2 && step <= 120) setDistance((d) => d + step);
            setFixes((items) => [...items, { id: (items.at(-1)?.id ?? 0) + 1, lat: next.lat, lon: next.lon, errorM: null, hdop: null, sats: null }].slice(-1000));
          }
        }
      } finally {
        streamReader.releaseLock();
        reader.current = null;
      }
    } catch (error) {
      if (mounted.current) setMessage(error instanceof Error ? error.message : "Could not open the serial port.");
    } finally {
      active.current = false;
      opening.current = false;
      if (opened) { try { await port?.close(); } catch { /* Port may have been unplugged. */ } }
      if (mounted.current) { setConnected(false); setConnecting(false); }
    }
  }

  function disconnect() {
    active.current = false;
    void reader.current?.cancel().catch(() => {});
    setMessage("Disconnected.");
  }

  return (
    <Card className="mb-5">
      <CardHeader title="USB receiver monitor" description="View standalone receiver readings here without opening its local dashboard." />
      <div className="space-y-4 px-5 py-4">
        <div className="flex flex-wrap items-center gap-3">
          <button type="button" disabled={connecting} onClick={connected ? disconnect : () => void connect()}
            className="rounded-xl bg-brand-500 px-4 py-2 text-sm font-semibold text-white hover:bg-brand-600">
            {connected ? "Disconnect USB" : "Connect USB receiver"}
          </button>
          <button type="button" onClick={() => { previous.current = null; setFixes([]); setDistance(0); setReading(null); setReceivedAt(0); }}
            className="rounded-xl border border-line px-3 py-2 text-sm">Clear session</button>
        </div>
        <p role="status" className="text-sm text-ink-muted">{message || "Connect the standalone receiver at 115200 baud in a Web Serial browser."}</p>
        <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
          <StatCard label="Distance travelled" value={`${distance.toFixed(1)} m`} />
          <StatCard label="Last packet" value={receivedAt ? `${Math.max(0, Math.floor((now - receivedAt) / 1000))} s ago` : "—"} />
          <StatCard label="Latitude" value={reading?.lat.toFixed(6) ?? "—"} />
          <StatCard label="Longitude" value={reading?.lon.toFixed(6) ?? "—"} />
          <StatCard label="RSSI" value={reading?.rssi ?? "—"} unit={reading ? "dBm" : undefined} />
          <StatCard label="SNR" value={reading?.snr.toFixed(2) ?? "—"} unit={reading ? "dB" : undefined} />
        </div>
        {reading && <ReceiverMap fixes={fixes} receiver={{ deviceId: "USB receiver", lat: reading.lat, lon: reading.lon, current: true }} />}
      </div>
    </Card>
  );
}
