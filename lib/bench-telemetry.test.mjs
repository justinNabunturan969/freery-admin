import assert from "node:assert/strict";
import test from "node:test";
import { readBenchTelemetry } from "./bench-telemetry.ts";

test("bench telemetry handles missing, valid and malformed feeds", async (t) => {
  const original = process.env.BENCH_RECEIVER_URL;
  t.after(() => {
    if (original === undefined) delete process.env.BENCH_RECEIVER_URL;
    else process.env.BENCH_RECEIVER_URL = original;
  });
  delete process.env.BENCH_RECEIVER_URL;
  assert.deepEqual(await readBenchTelemetry(), { configured: false, reading: null });

  process.env.BENCH_RECEIVER_URL = "http://receiver.test/data";
  const reading = { hasFix: true, lat: 14.5, lng: 121, rssi: -80, snr: 8, ageSec: 2, distanceM: 42 };
  const fetchMock = t.mock.method(globalThis, "fetch", async () => Response.json(reading));
  assert.deepEqual(await readBenchTelemetry(), { configured: true, reading });
  fetchMock.mock.mockImplementation(async () => Response.json({ ...reading, lat: 200 }));
  assert.deepEqual(await readBenchTelemetry(), { configured: true, reading: null });
  fetchMock.mock.mockImplementation(async () => { throw new Error("offline"); });
  assert.deepEqual(await readBenchTelemetry(), { configured: true, reading: null });
});
