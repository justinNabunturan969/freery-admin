import { NextResponse } from "next/server";
import { counterEventSchema } from "@freery/shared";
import { auth } from "@/lib/auth";
import { queryOne, transaction } from "@/lib/db";
import { fail, firstIssue, readJson } from "@/lib/api";
import { canCountAtStation, seatsAfterDelta } from "@/lib/rules";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * Add or remove one passenger.
 *
 * The server rules:
 *   - a station administrator counts at their own station, never at another
 *   - the master administrator can count at any station
 *   - neither the ferry total nor a passenger type can go below zero or above
 *     the capacity
 *   - every tap carries a client id, so a retried tap is counted once
 *   - the seat count is updated in the same step as the event
 *
 * The rules are checked before anything is written, and the ferry row is
 * locked while the check and the write happen, so two taps at the same time
 * cannot both pass the capacity check.
 */
export async function POST(request: Request) {
  const session = await auth();
  const user = session?.user;
  if (!user) return fail("Not signed in", 401);

  const body = await readJson(request);
  const parsed = counterEventSchema.safeParse(body);
  if (!parsed.success) {
    return fail(firstIssue(parsed.error), 400);
  }

  const { ferryId, passengerType, delta, clientId, stationId: askedStationId } =
    parsed.data;

  const isAdmin = user.role === "ADMIN";
  const ownStationId = user.stationId;

  // The station to count at. The master administrator may choose any station.
  // A station administrator always counts at their own station.
  let stationId: number;
  if (isAdmin) {
    const chosen = askedStationId ?? ownStationId ?? null;
    if (chosen === null || chosen === undefined) {
      return fail("Choose a station to count at", 400);
    }
    stationId = chosen;
  } else {
    if (ownStationId === null || ownStationId === undefined) {
      return fail("This account is not assigned to a station", 403);
    }
    const stationCheck = canCountAtStation(
      ownStationId,
      askedStationId ?? ownStationId,
    );
    if (!stationCheck.ok) return fail(stationCheck.message, stationCheck.status);
    stationId = ownStationId;
  }

  const station = await queryOne<{ id: number; name: string }>(
    `SELECT id, name FROM "Station" WHERE id = $1`,
    [stationId],
  );
  if (!station) return fail("The station was not found", 404);

  const result = await transaction(
    async (
      client,
    ): Promise<{ status: number; body: Record<string, unknown> }> => {
      const ferryResult = await client.query<{
        id: number;
        name: string;
        capacity: number;
        seatsAvailable: number;
        inOperation: boolean;
      }>(
        `SELECT id, name, capacity, "seatsAvailable", "inOperation"
         FROM "Ferry" WHERE id = $1 FOR UPDATE`,
        [ferryId],
      );
      const ferry = ferryResult.rows[0];
      if (!ferry) {
        return { status: 404, body: { error: "Unknown ferry" } };
      }

      const totalsResult = await client.query<{
        onBoard: number;
        typeOnBoard: number;
      }>(
        `SELECT COALESCE(sum(delta), 0)::int AS "onBoard",
                COALESCE(sum(delta) FILTER (WHERE "passengerType" = $2), 0)::int AS "typeOnBoard"
         FROM "PassengerEvent"
         WHERE "ferryId" = $1`,
        [ferryId, passengerType],
      );
      const currentOnBoard = totalsResult.rows[0]?.onBoard ?? 0;
      const currentTypeOnBoard = totalsResult.rows[0]?.typeOnBoard ?? 0;
      if (currentOnBoard < 0 || currentOnBoard > ferry.capacity) {
        return {
          status: 409,
          body: { error: "The passenger manifest needs a master-admin correction before counting can continue" },
        };
      }

      const currentSeats = ferry.capacity - currentOnBoard;

      // A retry uses the same client id. Look it up before validating the
      // delta, because the original event may already have changed the count.
      const existingResult = await client.query<{
        ferryId: number;
        stationId: number;
        userId: number | null;
        passengerType: string;
        delta: number;
      }>(
        `SELECT "ferryId", "stationId", "userId", "passengerType", delta
         FROM "PassengerEvent" WHERE "clientId" = $1`,
        [clientId],
      );
      const existing = existingResult.rows[0];
      if (existing) {
        const sameRequest =
          existing.ferryId === ferryId &&
          existing.stationId === stationId &&
          existing.userId === Number(user.id) &&
          existing.passengerType === passengerType &&
          existing.delta === delta;
        if (!sameRequest) {
          return {
            status: 409,
            body: { error: "This count request id was already used for a different change" },
          };
        }

        await client.query(
          `UPDATE "Ferry" SET "seatsAvailable" = $2, "updatedAt" = now() WHERE id = $1`,
          [ferryId, currentSeats],
        );
        return {
          status: 200,
          body: {
            counted: false,
            duplicate: true,
            ferryId,
            seatsAvailable: currentSeats,
            capacity: ferry.capacity,
            onBoard: currentOnBoard,
            typeOnBoard: currentTypeOnBoard,
          },
        };
      }

      if (!ferry.inOperation) {
        return {
          status: 409,
          body: { error: "This ferry is out of operation and cannot be counted" },
        };
      }

      if (currentTypeOnBoard + delta < 0) {
        return {
          status: 409,
          body: { error: "There are no passengers of this type aboard to remove" },
        };
      }

      // The rules first, so a refused tap never writes anything.
      const check = seatsAfterDelta(currentSeats, delta, ferry.capacity);
      if (!check.ok) {
        return { status: check.status, body: { error: check.message } };
      }

      const inserted = await client.query(
        `INSERT INTO "PassengerEvent"
           ("ferryId", "stationId", "userId", "passengerType", delta, "clientId")
         VALUES ($1, $2, $3, $4, $5, $6)
         ON CONFLICT ("clientId") DO NOTHING
         RETURNING id`,
        [ferryId, stationId, Number(user.id), passengerType, delta, clientId],
      );
      if (inserted.rowCount === 0) {
        return {
          status: 409,
          body: { error: "This count request id was already used; retry with the original request" },
        };
      }

      await client.query(
        `UPDATE "Ferry" SET "seatsAvailable" = $2, "updatedAt" = now() WHERE id = $1`,
        [ferryId, check.seats],
      );

      const onBoard = currentOnBoard + delta;
      return {
        status: 200,
        body: {
          counted: true,
          duplicate: false,
          ferryId,
          ferryName: ferry.name,
          stationId,
          passengerType,
          delta,
          seatsAvailable: check.seats,
          capacity: ferry.capacity,
          onBoard,
          typeOnBoard: currentTypeOnBoard + delta,
        },
      };
    },
  );

  return NextResponse.json(result.body, { status: result.status });
}
