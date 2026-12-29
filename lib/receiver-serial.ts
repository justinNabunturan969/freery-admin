export type ReceiverReading = { lat: number; lon: number; rssi: number; snr: number };

export function parseReceiverLine(line: string): ReceiverReading | null {
  const match = /Rx -> Lat:\s*(-?\d+(?:\.\d+)?),\s*Lng:\s*(-?\d+(?:\.\d+)?)\s*\|\s*RSSI:\s*(-?\d+)\s*\|\s*SNR:\s*(-?\d+(?:\.\d+)?)/.exec(line);
  if (!match) return null;
  const lat = Number(match[1]), lon = Number(match[2]);
  const rssi = Number(match[3]), snr = Number(match[4]);
  if (![lat, lon, rssi, snr].every(Number.isFinite) || Math.abs(lat) > 90 || Math.abs(lon) > 180) return null;
  return { lat, lon, rssi, snr };
}
