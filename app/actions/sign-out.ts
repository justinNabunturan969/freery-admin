"use server";

import { auth, signOut } from "@/lib/auth";
import { logActivitySafe } from "@/lib/audit";

/**
 * The sign out action.
 *
 * It lives in its own file so it can be used from a server component and
 * from a client component, the account menu in the top bar.
 */
export async function signOutAction(): Promise<void> {
  const session = await auth();
  const user = session?.user;

  if (user) {
    /*
     * The time is the clock of the server and not the clock of the database,
     * because the session token is stamped with the clock of the server too.
     * The two are compared to say whether a session was ended after it was
     * made, and a sign in that comes straight after a sign out has to work.
     */
    await logActivitySafe({
      userId: Number(user.id),
      userName: user.name ?? null,
      action: "LOGOUT",
      entityType: "User",
      entityId: Number(user.id),
      createdAt: new Date(),
    });
  }

  await signOut({ redirectTo: "/login" });
}
