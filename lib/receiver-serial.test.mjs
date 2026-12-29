import assert from "node:assert/strict";
import test from "node:test";
import { parseReceiverLine } from "./receiver-serial.ts";

test("parses standalone receiver output and rejects unrelated or invalid lines", () => {
  assert.deepEqual(parseReceiverLine("Rx -> Lat: 14.557562, Lng: 121.067727 | RSSI: -28 | SNR: 9.50"),
    { lat: 14.557562, lon: 121.067727, rssi: -28, snr: 9.5 });
  assert.equal(parseReceiverLine("Rx -> Lat: 91, Lng: 121 | RSSI: -28 | SNR: 9"), null);
  assert.equal(parseReceiverLine("LoRa Receiver Ready"), null);
});
