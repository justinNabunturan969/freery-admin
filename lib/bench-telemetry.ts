import { z } from "zod";

const readingSchema = z.object({
  hasFix: z.boolean(),
  lat: z.number().finite().min(-90).max(90),
  lng: z.number().finite().min(-180).max(180),
  rssi: z.number().finite(),
  snr: z.number().finite(),
  ageSec: z.number().finite().nonnegative(),
  distanceM: z.number().finite().nonnegative(),
});

export type BenchReading = z.infer<typeof readingSchema>;

export async function readBenchTelemetry(): Promise<{
  configured: boolean;
  reading: BenchReading | null;
}> {
  const url = process.env.BENCH_RECEIVER_URL;
  if (!url) return { configured: false, reading: null };

  try {
    const response = await fetch(url, {
      cache: "no-store",
      signal: AbortSignal.timeout(4000),
    });
    if (!response.ok) return { configured: true, reading: null };
    const result = readingSchema.safeParse(await response.json());
    return { configured: true, reading: result.success ? result.data : null };
  } catch {
    return { configured: true, reading: null };
  }
}
