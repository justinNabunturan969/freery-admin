import { NextResponse } from "next/server";
import { auth } from "@/lib/auth";
import { query } from "@/lib/db";
import type { FerryTelemetry, PreviewFerry, PreviewStation } from "@/lib/preview";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * The live fleet snapshot for the preview.
 *
 * One request returns the ferries and the stations that are on the route
 * right now, so the picture and the numbers under it always come from the
 * same read. The route is deliberately outside `/api/admin`, because the
 * station app reads it too: the master administrator and the station
 * administrators see the same route.
 *
 * Nothing is written here, and nothing is cached, so a ferry or a station the
 * master administrator adds shows up on the next poll.
 */
export async function GET() {
  const session = await auth();
  if (!session?.user) {
    return NextResponse.json({ error: "Not signed in" }, { status: 401 });
  }

  const ferries = await query<PreviewFerry>(
    `SELECT f.id, f.name, f.status, f.lat, f.lon, f.speed,
            LEAST(f.capacity, GREATEST(0, f.capacity - COALESCE(pc."onBoard", 0)))::int AS "seatsAvailable",
            f.capacity, f."inOperation", f."receivedAt", f.color
     FROM "Ferry" f
     LEFT JOIN (
       SELECT "ferryId", sum(delta)::int AS "onBoard"
       FROM "PassengerEvent"
       GROUP BY "ferryId"
     ) pc ON pc."ferryId" = f.id
     ORDER BY f.id`,
  );

  const stations = await query<PreviewStation>(
    `SELECT id, name, lat, lon, "order", "isOpen"
     FROM "Station"
     ORDER BY "order"`,
  );

  const telemetry = await query<FerryTelemetry>(
    `SELECT DISTINCT ON (g."ferryId")
       g."ferryId", g.lat, g.lon, g.speed, g.seq, g.rssi, g.snr, g.hdop, g.sats, g."receivedAt"
     FROM "GpsLog" g
     WHERE g."ferryId" IS NOT NULL
     ORDER BY g."ferryId", g."receivedAt" DESC, g.id DESC`,
  );

  return NextResponse.json(
    {
      servedAt: new Date().toISOString(),
      ferries,
      stations,
      telemetry,
    },
    { headers: { "cache-control": "no-store" } },
  );
}
