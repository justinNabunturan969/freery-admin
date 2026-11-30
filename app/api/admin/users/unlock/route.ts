import { auth } from "@/lib/auth";
import { query, queryOne } from "@/lib/db";
import { fail, ok, readJson } from "@/lib/api";
import { logActivity } from "@/lib/audit";
import { isMasterAdmin } from "@/lib/mode";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * Unlock an account.
 *
 * Five wrong passwords lock an account for fifteen minutes. That is the right
 * answer for a password that is being guessed, and the wrong answer for the
 * person who cannot get into their own account. The master administrator can
 * let them in again straight away.
 *
 * Only the master administrator does this.
 */
export async function POST(request: Request) {
  const session = await auth();
  const user = session?.user;
  if (!user) return fail("Not signed in", 401);

  if (!isMasterAdmin(user.role)) {
    return fail("Only the master administrator can unlock an account", 403);
  }

  const body = await readJson(request);
  const id = Number((body as { id?: unknown } | null)?.id);
  if (!Number.isInteger(id) || id <= 0) {
    return fail("Which account?", 400);
  }

  const target = await queryOne<{
    id: number;
    username: string;
    name: string;
    failedLogins: number;
    lockedUntil: Date | null;
  }>(
    `SELECT id, username, name, "failedLogins", "lockedUntil" FROM "User" WHERE id = $1`,
    [id],
  );
  if (!target) return fail("Unknown account", 404);

  await query(
    `UPDATE "User"
     SET "failedLogins" = 0, "lockedUntil" = NULL, "updatedAt" = now()
     WHERE id = $1`,
    [id],
  );

  await logActivity({
    userId: target.id,
    userName: target.name,
    action: "ACCOUNT_UNLOCKED",
    entityType: "User",
    entityId: target.id,
    reason: `Unlocked by ${user.name ?? user.username}`,
    details: {
      account: target.username,
      failedLogins: target.failedLogins,
      unlockedBy: user.username,
    },
  });

  return ok({ id: target.id });
}
