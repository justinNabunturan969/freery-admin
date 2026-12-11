import { passengerCorrectionSchema } from "@freery/shared";
import { auth } from "@/lib/auth";
import { transaction } from "@/lib/db";
import { fail, firstIssue, ok, readJson } from "@/lib/api";
import { logActivity } from "@/lib/audit";
import { getManifest } from "@/lib/queries";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** The passenger manifest, the counts the admin screens show and export. */
export async function GET() {
  /*
   * The session is read here, on the server, and not only in the middleware.
   *
   * The middleware runs on the edge and cannot reach the database, so it does
   * not know that a session was ended. A route that reads the session itself
   * does know, so an ended session stops working here as well.
   */
  const session = await auth();
  if (!session?.user) return fail("Not signed in", 401);

  const manifest = await getManifest();
  return ok({ manifest });
}

/**
 * Correct one line of the passenger manifest.
 *
 * The manifest is worked out from the passenger events, so a correction
 * cannot simply overwrite a number. The route works out the difference
 * between the count that is on record and the count the administrator says
 * is right, and writes that difference as a new event, so the history stays
 * complete. The reason is required and is kept in the audit log.
 */
export async function PATCH(request: Request) {
  const session = await auth();
  const user = session?.user;
  if (!user) return fail("Not signed in", 401);

  const body = await readJson(request);
  const parsed = passengerCorrectionSchema.safeParse(body);
  if (!parsed.success) {
    return fail(firstIssue(parsed.error), 400);
  }

  const { ferryId, stationId, passengerType, onBoard, reason, occurredAt } = parsed.data;

  const correction = await transaction(async (client) => {
    const ferryResult = await client.query<{
      id: number;
      name: string;
      capacity: number;
    }>(
      `SELECT id, name, capacity FROM "Ferry" WHERE id = $1 FOR UPDATE`,
      [ferryId],
    );
    const ferry = ferryResult.rows[0];
    if (!ferry) return { status: 404, error: "Unknown ferry" };

    const stationResult = await client.query<{ id: number; name: string }>(
      `SELECT id, name FROM "Station" WHERE id = $1`,
      [stationId],
    );
    const station = stationResult.rows[0];
    if (!station) return { status: 404, error: "Unknown station" };

    const totalsResult = await client.query<{
      totalOnBoard: number;
      recorded: number;
    }>(
      `SELECT COALESCE(sum(delta), 0)::int AS "totalOnBoard",
              COALESCE(sum(delta) FILTER (
                WHERE "stationId" = $2 AND "passengerType" = $3
              ), 0)::int AS recorded
       FROM "PassengerEvent"
       WHERE "ferryId" = $1`,
      [ferryId, stationId, passengerType],
    );
    const totalOnBoard = totalsResult.rows[0]?.totalOnBoard ?? 0;
    const recorded = totalsResult.rows[0]?.recorded ?? 0;
    const difference = onBoard - recorded;

    if (difference === 0) {
      return { changed: false as const, recorded };
    }

    // Recompute free seats from the event log while holding the same ferry
    // lock used by counter taps. This prevents a concurrent tap being lost.
    const correctedTotal = totalOnBoard + difference;
    if (correctedTotal < 0 || correctedTotal > ferry.capacity) {
      return {
        status: 409,
        error: "The corrected count would put more passengers aboard than the ferry can carry",
      };
    }

    await client.query(
      `INSERT INTO "PassengerEvent"
         ("ferryId", "stationId", "userId", "passengerType", delta, "clientId", "createdAt")
       VALUES ($1, $2, $3, $4, $5, $6, COALESCE($7::timestamptz, now()))`,
      [
        ferryId,
        stationId,
        Number(user.id),
        passengerType,
        difference > 0 ? 1 : -1,
        `admin-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`,
        occurredAt ?? null,
      ],
    );

    // The event log only holds single steps, so a correction of more than one
    // passenger is written as several steps.
    const steps = Math.abs(difference);
    for (let step = 1; step < steps; step += 1) {
      await client.query(
        `INSERT INTO "PassengerEvent"
           ("ferryId", "stationId", "userId", "passengerType", delta, "clientId", "createdAt")
         VALUES ($1, $2, $3, $4, $5, $6, COALESCE($7::timestamptz, now()))`,
        [
          ferryId,
          stationId,
          Number(user.id),
          passengerType,
          difference > 0 ? 1 : -1,
          `admin-${Date.now()}-${step}-${Math.random().toString(36).slice(2, 10)}`,
          occurredAt ?? null,
        ],
      );
    }

    await client.query(
      `UPDATE "Ferry" SET "seatsAvailable" = $2, "updatedAt" = now() WHERE id = $1`,
      [ferryId, ferry.capacity - correctedTotal],
    );

    return {
      changed: true as const,
      recorded,
      difference,
      ferryName: ferry.name,
      stationName: station.name,
    };
  });

  if ("error" in correction) {
    return fail(correction.error ?? "The passenger count could not be corrected", correction.status);
  }
  if (!correction.changed) {
    return ok({ changed: false, onBoard: correction.recorded });
  }

  await logActivity({
    userId: Number(user.id),
    userName: user.name ?? null,
    action: "PASSENGER_MANIFEST_CORRECTED",
    entityType: "PassengerEvent",
    entityId: ferryId,
    reason,
    details: {
      ferry: correction.ferryName,
      station: correction.stationName,
      passengerType,
      from: correction.recorded,
      to: onBoard,
      difference: correction.difference,
    },
  });

  const manifest = await getManifest();
  return ok({ changed: true, onBoard, manifest });
}
