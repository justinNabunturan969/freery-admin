import { NextResponse } from "next/server";
import { createFerrySchema, pickFreeFerryColor, updateFerrySchema } from "@freery/shared";
import { auth } from "@/lib/auth";
import { query, queryOne, transaction } from "@/lib/db";
import { fail, firstIssue, ok, readJson } from "@/lib/api";
import { logActivity } from "@/lib/audit";
import { canEditFleet } from "@/lib/mode";
import {
  getFerries,
  getFirstStation,
  getUsedFerryColors,
  type FerryHealthRow,
} from "@/lib/queries";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** The fleet list, with the health numbers the admin screens show. */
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

  const ferries = await getFerries();
  return ok({ ferries });
}

/**
 * Add a ferry to the fleet.
 *
 * Only the head administrator may do this. A new boat starts at the first
 * station on the route, so it is on the line in the live preview and on the
 * passenger website straight away instead of waiting in the list of boats
 * with no position. It has not sent a GPS packet yet, and the packet time
 * stays empty, so the hardware page still says that honestly.
 *
 * The boat is also given an identity colour: the first colour nobody else in
 * the fleet is using, so a passenger can tell the boats apart at a glance.
 *
 * There is no trip status to choose. The database works it out from the boat's
 * own packets, so the console cannot put a status on a boat that the boat has
 * not reported.
 */
export async function POST(request: Request) {
  const session = await auth();
  const user = session?.user;
  if (!user) return fail("Not signed in", 401);

  if (!canEditFleet(user.role)) {
    return fail("Only the master administrator can add a ferry", 403);
  }

  const body = await readJson(request);
  const parsed = createFerrySchema.safeParse(body);
  if (!parsed.success) {
    return fail(firstIssue(parsed.error), 400);
  }

  const { name, capacity, seatsAvailable, inOperation } = parsed.data;
  const nextCapacity = capacity ?? 40;
  if (seatsAvailable !== undefined) {
    return fail("A new ferry starts empty; record passengers through the counter", 400);
  }
  const nextSeats = nextCapacity;

  // The starting point is always the first station on the route.
  const startStation = await getFirstStation();

  // The identity colour is the first one nobody is using.
  const color = pickFreeFerryColor(await getUsedFerryColors());

  const created = await queryOne<FerryHealthRow>(
    `INSERT INTO "Ferry"
       (name, lat, lon, speed, "seatsAvailable", capacity, "inOperation", color)
     VALUES ($1, $2::double precision, $3::double precision, 0,
             $4::integer, $5::integer, COALESCE($6::boolean, TRUE), $7::text)
     RETURNING id, name, status, lat, lon, speed, "seatsAvailable", capacity,
               "inOperation", "receivedAt", "lastSeq", color`,
    [
      name.trim(),
      startStation?.lat ?? null,
      startStation?.lon ?? null,
      nextSeats,
      nextCapacity,
      inOperation ?? null,
      color,
    ],
  );

  await logActivity({
    userId: Number(user.id),
    userName: user.name ?? null,
    action: "FERRY_CREATED",
    entityType: "Ferry",
    entityId: created?.id ?? null,
    details: {
      changes: [
        `added ${name.trim()}`,
        `capacity ${nextCapacity}`,
        inOperation === false ? "out of service" : "in service",
        startStation ? `starting at ${startStation.name}` : "no station on the route yet",
        `colour ${color}`,
      ],
    },
  });

  return ok({ ferry: created });
}

/**
 * Remove a ferry from the fleet.
 *
 * Only the master administrator may do this. A ferry that has been in service
 * keeps its passenger counts and its GPS history, so it cannot be deleted: take
 * it out of service instead and it leaves the passenger site on its own.
 */
export async function DELETE(request: Request) {
  const session = await auth();
  const user = session?.user;
  if (!user) return fail("Not signed in", 401);

  if (!canEditFleet(user.role)) {
    return fail("Only the master administrator can remove a ferry", 403);
  }

  const id = Number(new URL(request.url).searchParams.get("id"));
  if (!Number.isInteger(id) || id <= 0) return fail("Which ferry?", 400);

  const removal = await transaction(async (client) => {
    const ferryResult = await client.query<{ id: number; name: string }>(
      `SELECT id, name FROM "Ferry" WHERE id = $1 FOR UPDATE`,
      [id],
    );
    const ferry = ferryResult.rows[0];
    if (!ferry) return { status: 404 as const, error: "Unknown ferry" };

    const usedResult = await client.query<{ events: number; packets: number }>(
      `SELECT (SELECT count(*)::int FROM "PassengerEvent" WHERE "ferryId" = $1) AS events,
              (SELECT count(*)::int FROM "GpsLog" WHERE "ferryId" = $1) AS packets`,
      [id],
    );
    const used = usedResult.rows[0];
    if ((used?.events ?? 0) > 0 || (used?.packets ?? 0) > 0) {
      return {
        status: 409 as const,
        error: "This ferry has already been in service, so it keeps its history. Take it out of service instead.",
      };
    }

    await client.query(`DELETE FROM "Ferry" WHERE id = $1`, [id]);
    return { ferry };
  });

  if ("error" in removal) return fail(removal.error ?? "The ferry could not be removed", removal.status);
  const ferry = removal.ferry;

  await logActivity({
    userId: Number(user.id),
    userName: user.name ?? null,
    action: "FERRY_REMOVED",
    entityType: "Ferry",
    entityId: id,
    details: { changes: [`removed ${ferry.name}`], ferry: ferry.name },
  });

  return ok({ removed: id });
}

/**
 * Ferry control.
 *
 * Capacity changes keep the passenger total derived from the event log.
 * Manual count corrections belong in the passenger manifest, where the
 * station and passenger type are recorded with the correction.
 */
export async function PATCH(request: Request) {
  const session = await auth();
  const user = session?.user;
  if (!user) return fail("Not signed in", 401);

  // Editing a ferry is reserved for the master administrator. Station
  // accounts are refused here, in the middleware, and by the database role.
  if (!canEditFleet(user.role)) {
    return fail("Only the master administrator can change the ferries", 403);
  }

  const body = await readJson(request);
  const parsed = updateFerrySchema.safeParse(body);
  if (!parsed.success) {
    return fail(firstIssue(parsed.error), 400);
  }

  const { id, capacity, inOperation, seatsAvailable } = parsed.data;

  if (seatsAvailable !== undefined) {
    return fail("Correct passenger totals from the passenger manifest", 400);
  }

  if (capacity === undefined && inOperation === undefined) {
    return fail("Nothing to change", 400);
  }

  const result = await transaction(async (client) => {
    const ferryResult = await client.query<{
      id: number;
      name: string;
      capacity: number;
      seatsAvailable: number;
      lat: number | null;
      lon: number | null;
      inOperation: boolean;
      color: string | null;
    }>(
      `SELECT id, name, capacity, "seatsAvailable", lat, lon, "inOperation", color
       FROM "Ferry" WHERE id = $1 FOR UPDATE`,
      [id],
    );
    const ferry = ferryResult.rows[0];
    if (!ferry) return { status: 404 as const, error: "Unknown ferry" };

    const nextCapacity = capacity ?? ferry.capacity;
    const passengerResult = await client.query<{ onBoard: number }>(
      `SELECT COALESCE(sum(delta), 0)::int AS "onBoard"
       FROM "PassengerEvent" WHERE "ferryId" = $1`,
      [id],
    );
    const onBoard = passengerResult.rows[0]?.onBoard ?? 0;
    if (onBoard < 0 || onBoard > nextCapacity) {
      return {
        status: 409 as const,
        error: "The recorded passenger total is outside the ferry capacity. Correct the passenger manifest first.",
      };
    }
    const nextSeats = nextCapacity - onBoard;

    // A boat without a position starts at the first station when returned to
    // service. The row lock keeps this update ordered with passenger taps.
    const staysInService = inOperation ?? ferry.inOperation;
    const needsStartPosition = ferry.lat === null && ferry.lon === null && staysInService;
    const startStation = needsStartPosition ? await getFirstStation() : null;

    // Give a boat without a colour the first colour nobody else is using.
    const color = ferry.color
      ? null
      : pickFreeFerryColor(await getUsedFerryColors());

    const updatedResult = await client.query<FerryHealthRow>(
      `UPDATE "Ferry"
       SET capacity = $2,
           "inOperation" = COALESCE($3, "inOperation"),
           "seatsAvailable" = $4,
           lat = COALESCE($5, lat),
           lon = COALESCE($6, lon),
           speed = COALESCE($7, speed),
           color = COALESCE($8, color),
           "updatedAt" = now()
       WHERE id = $1
       RETURNING id, name, status, lat, lon, speed, "seatsAvailable", capacity,
                 "inOperation", "receivedAt", "lastSeq", color`,
      [
        id,
        nextCapacity,
        inOperation ?? null,
        nextSeats,
        startStation?.lat ?? null,
        startStation?.lon ?? null,
        startStation ? 0 : null,
        color,
      ],
    );

    return {
      status: 200 as const,
      ferry: updatedResult.rows[0],
      ferryName: ferry.name,
      oldSeats: ferry.seatsAvailable,
      nextSeats,
      startStationName: startStation?.name ?? null,
      color,
    };
  });

  if ("error" in result) {
    return fail(result.error ?? "The ferry could not be updated", result.status);
  }

  const changes: string[] = [];
  if (capacity !== undefined) changes.push(`capacity to ${capacity}`);
  if (inOperation !== undefined) {
    changes.push(inOperation ? "back in service" : "out of service");
  }
  if (result.nextSeats !== result.oldSeats) {
    changes.push(`seats available adjusted from ${result.oldSeats} to ${result.nextSeats} using the passenger event total`);
  }
  if (result.startStationName) changes.push(`starting at ${result.startStationName}`);
  if (result.color) changes.push(`colour ${result.color}`);

  await logActivity({
    userId: Number(user.id),
    userName: user.name ?? null,
    action: "FERRY_UPDATED",
    entityType: "Ferry",
    entityId: id,
    details: { changes, ferry: result.ferryName },
  });

  return ok({ ferry: result.ferry });
}
