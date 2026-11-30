import { auth } from "@/lib/auth";
import { queryOne } from "@/lib/db";
import { fail, ok, readJson } from "@/lib/api";
import { logActivity } from "@/lib/audit";
import { isMasterAdmin } from "@/lib/mode";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * End a session.
 *
 * The session is a signed token, so the server cannot throw it away. It can
 * beat it: the account is written to the audit log as signed out, and every
 * request afterwards compares the token with that entry. A token that was made
 * before the sign out stops working, and the person is asked to sign in again.
 *
 * Only the master administrator does this. The station administrator signs
 * itself out with the Sign out button in the bar.
 */
export async function POST(request: Request) {
  const session = await auth();
  const user = session?.user;
  if (!user) return fail("Not signed in", 401);

  if (!isMasterAdmin(user.role)) {
    return fail("Only the master administrator can end a session", 403);
  }

  const body = await readJson(request);
  const id = Number((body as { id?: unknown } | null)?.id);
  if (!Number.isInteger(id) || id <= 0) {
    return fail("Which account?", 400);
  }

  if (String(id) === String(user.id)) {
    return fail("Use Sign out in the bar to end your own session", 409);
  }

  const target = await queryOne<{ id: number; username: string; name: string }>(
    `SELECT id, username, name FROM "User" WHERE id = $1`,
    [id],
  );
  if (!target) return fail("Unknown account", 404);

  /*
   * The time is the clock of the server and not the clock of the database,
   * because the session token is stamped with the clock of the server too.
   * The two are compared to say whether a session was ended after it was
   * made, and the person has to be able to sign in again straight away.
   */
  try {
    await logActivity({
      userId: target.id,
      userName: target.name,
      action: "LOGOUT",
      entityType: "User",
      entityId: target.id,
      reason: `Ended by ${user.name ?? user.username}`,
      details: { account: target.username, endedBy: user.username },
      createdAt: new Date(),
    });
  } catch {
    /*
     * The session is ended by the audit log, so a log that could not be
     * written means the session was not ended. Saying so is better than
     * saying it worked.
     */
    return fail("The session could not be ended, try again", 500);
  }

  return ok({ id: target.id });
}
