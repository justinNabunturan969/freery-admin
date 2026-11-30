import { NextResponse } from "next/server";
import NextAuth, { type NextAuthRequest } from "next-auth";
import { authConfig } from "@/lib/auth.config";
import {
  MODE,
  DEVICE_PREFIXES,
  canEditFleet,
  homePathForRole,
  isAdminPath,
  isMasterAdmin,
  requestHostIsAllowed,
} from "@/lib/mode";

/**
 * Mode check, session check and role check for every route.
 *
 * This file only uses the edge safe half of the auth setup, because the
 * middleware runs on the edge runtime and cannot open a database connection.
 *
 * The rules, in order:
 *   1. The station process never serves the head station's ingest route. The
 *      head station process serves it and nothing else changes with the mode:
 *      the station administrator and the master administrator now live in the
 *      same console, so the counting screen is open to both.
 *   2. The device routes are public, they carry their own device key.
 *   3. Everything else needs a session.
 *   4. A signed in account is never left sitting on the sign in page. It goes
 *      to the page it belongs to, which is what makes the back button leave
 *      the console instead of coming back to a sign in form.
 *   5. The role decides what an account may do. A station administrator may
 *      read, may count at its own station and may manage the accounts of its
 *      own station. Everything that changes the fleet, the stations or the
 *      head station's own boards is refused here, again in the route handler,
 *      and by the database.
 *   6. In the admin process, only the head station PC may open a page.
 */

const { auth } = NextAuth(authConfig);

/** A plain "not found" answer for the routes of the other mode. */
function notFound() {
  return new NextResponse("Not found", {
    status: 404,
    headers: { "content-type": "text/plain; charset=utf-8" },
  });
}

export default auth((request: NextAuthRequest) => {
  const { pathname } = request.nextUrl;
  const session = request.auth?.user;
  const role = session?.role;
  const isManager = isMasterAdmin(role);

  // 1. The station process never serves the head station's ingest route.
  if (MODE === "counter" && isAdminPath(pathname)) return notFound();

  // 2. The device routes carry their own key, so they have no session.
  if (
    DEVICE_PREFIXES.some(
      (prefix) => pathname === prefix || pathname.startsWith(`${prefix}/`),
    )
  ) {
    return NextResponse.next();
  }

  const isPublic =
    pathname === "/login" ||
    pathname === "/not-found" ||
    pathname.startsWith("/api/auth");

  // 3. Session check.
  if (!session) {
    if (isPublic) return NextResponse.next();
    if (pathname.startsWith("/api/")) {
      return NextResponse.json({ error: "Not signed in" }, { status: 401 });
    }
    const url = new URL("/login", request.nextUrl);
    if (pathname !== "/") url.searchParams.set("callbackUrl", pathname);
    return NextResponse.redirect(url);
  }

  // 4. A signed in account does not stay on the sign in page.
  //
  //    The sign in page left in the history is what made the back button
  //    look like it had signed the person in again: back went to the sign in
  //    form and forward came back to the console. The account is sent to its
  //    own page instead, and the sign in page is left behind for the people
  //    who are not signed in.
  if (pathname === "/login") {
    return NextResponse.redirect(
      new URL(homePathForRole(role), request.nextUrl),
    );
  }

  // 5. Role checks on the server, for every protected route.
  //
  //    Changing a ferry or a station is the master administrator's job only.
  //    The station accounts may read everything and write everything else, but
  //    the two fleet write routes are refused here, again in the route
  //    handler, and by the database role.
  const isWrite = request.method !== "GET" && request.method !== "HEAD";

  if (pathname.startsWith("/api/counter") && role !== "STAFF" && role !== "ADMIN") {
    return NextResponse.json({ error: "Not allowed" }, { status: 403 });
  }

  if (pathname.startsWith("/api/admin") && !isManager) {
    /*
     * A station administrator may read the console, may count at its own
     * station, may mark where a receiver really is and may manage the
     * accounts of its own station. It may not change the fleet, the stations,
     * the receivers or the head station's network.
     */
    const isRead = !isWrite;
    const isOwnAccounts = pathname === "/api/admin/users";
    const isBenchMark = pathname === "/api/admin/gps-reference";

    if (!isRead && !isOwnAccounts && !isBenchMark) {
      return NextResponse.json({ error: "Not allowed" }, { status: 403 });
    }
  }

  if (
    isWrite &&
    !canEditFleet(role) &&
    (pathname === "/api/admin/ferries" || pathname === "/api/admin/stations")
  ) {
    return NextResponse.json(
      { error: "Only the head administrator can change the ferries and the stations" },
      { status: 403 },
    );
  }

  // 6. In the admin process, only the head station PC may open a page.
  //    The station process is reached from the stations themselves, so it has
  //    no host restriction. It is protected by the login and by the tunnel.
  if (
    MODE === "admin" &&
    !pathname.startsWith("/api/ingest") &&
    !requestHostIsAllowed(request)
  ) {
    return NextResponse.json(
      { error: "The admin console only opens on the head station PC" },
      { status: 403 },
    );
  }

  const response = NextResponse.next();

  /*
   * The console is never kept in the browser's cache.
   *
   * Without this, the back button can bring a signed in page back after the
   * person has signed out, and the page looks as if it never signed them out
   * at all. The console holds live data, so it is fetched again every time.
   */
  if (!pathname.startsWith("/api/")) {
    response.headers.set("Cache-Control", "no-store");
  }

  return response;
});

export const config = {
  matcher: [
    "/((?!api/auth|_next/static|_next/image|favicon.ico|manifest.webmanifest|logo/|icons/|sw.js).*)",
  ],
};
