import NextAuth from "next-auth";
import Credentials from "next-auth/providers/credentials";
import bcrypt from "bcryptjs";
import type { UserRole } from "@freery/shared";
import { authConfig, copyAccountToSession } from "@/lib/auth.config";
import { query, queryOne } from "@/lib/db";
import { logActivitySafe } from "@/lib/audit";

/**
 * Auth.js with a credentials login.
 *
 * Passwords are bcrypt hashes. Repeated failures lock the account for a
 * while, and a disabled account can never sign in. The role is copied into the
 * token so every route can check it on the server, and the account is read
 * again on every request, so a change to the account takes effect at once.
 */

const MAX_FAILED_LOGINS = 5;
const LOCK_MINUTES = 15;

/**
 * A hash to compare against when the username is not known.
 *
 * The comparison is the slow part of a sign in, so the time a failed attempt
 * takes says whether the account exists: a wrong username would answer at
 * once and a wrong password a moment later, and that is enough to work out
 * which usernames are real. So the same comparison is done either way.
 */
const UNKNOWN_ACCOUNT_HASH =
  "$2b$12$IKxlrB1rNmxzfM0cwMkVGOWjTJWxaOWUzzUeJD5rZMcL6CXvISdDW";

interface UserRow {
  id: number;
  username: string;
  name: string;
  passwordHash: string;
  role: UserRole;
  stationId: number | null;
  isActive: boolean;
  failedLogins: number;
  lockedUntil: Date | null;
}

/**
 * The account as it is now, not as it was when the session was made.
 *
 * The role and the station are copied into the token when the account signs
 * in, and the token lives for eight hours. An account that was moved to
 * another station, or that was taken off the master administrator, would keep
 * the old answer for the rest of the session. The session is checked against
 * the account on every request, so the change takes effect at once.
 */
export interface AccountState {
  id: number;
  username: string;
  name: string;
  role: UserRole;
  stationId: number | null;
  isActive: boolean;
  /** When the account last signed in, by anybody. */
  lastLoginAt: Date | null;
  /** When the account was last signed out, by anybody. */
  lastLogoutAt: Date | null;
}

/**
 * The account behind a session, read from the database.
 */
export async function readAccount(
  userId: number,
): Promise<AccountState | null> {
  if (!Number.isInteger(userId) || userId <= 0) return null;

  return queryOne<AccountState>(
    `SELECT u.id, u.username, u.name, u.role, u."stationId", u."isActive",
            (SELECT max(a."createdAt") FROM "ActivityLog" a
              WHERE a."userId" = u.id AND a.action = 'LOGIN') AS "lastLoginAt",
            (SELECT max(a."createdAt") FROM "ActivityLog" a
              WHERE a."userId" = u.id AND a.action = 'LOGOUT') AS "lastLogoutAt"
     FROM "User" u
     WHERE u.id = $1`,
    [userId],
  );
}

export const { handlers, auth, signIn, signOut } = NextAuth({
  ...authConfig,
  providers: [
    Credentials({
      name: "Freery",
      credentials: {
        username: { label: "Username", type: "text" },
        password: { label: "Password", type: "password" },
      },
      async authorize(credentials) {
        const username = String(credentials?.username ?? "").trim().toLowerCase();
        const password = String(credentials?.password ?? "");
        if (!username || !password) return null;

        const user = await queryOne<UserRow>(
          `SELECT id, username, name, "passwordHash", role, "stationId", "isActive",
                  "failedLogins", "lockedUntil"
           FROM "User" WHERE lower(username) = $1`,
          [username],
        );

        /*
         * The password is compared either way, so that a failed attempt takes
         * the same time whether the account exists or not.
         */
        const matches = await bcrypt.compare(
          password,
          user?.passwordHash ?? UNKNOWN_ACCOUNT_HASH,
        );

        if (!user) return null;
        if (!user.isActive) return null;

        const now = new Date();
        const lockedUntil = user.lockedUntil ? new Date(user.lockedUntil) : null;
        const isLocked = lockedUntil !== null && lockedUntil > now;
        if (isLocked) return null;

        if (!matches) {
          /*
           * Five failures lock the account for fifteen minutes.
           *
           * When the lock has run out, the account starts a new round of five,
           * so one mistyped password after the lock does not lock it again
           * straight away.
           */
          const previous =
            lockedUntil !== null && lockedUntil <= now ? 0 : user.failedLogins;
          const failed = previous + 1;
          const locked = failed >= MAX_FAILED_LOGINS;

          await query(
            `UPDATE "User"
             SET "failedLogins" = $1,
                 "lockedUntil" = $2,
                 "updatedAt" = now()
             WHERE id = $3`,
            [
              failed,
              locked ? new Date(now.getTime() + LOCK_MINUTES * 60_000) : null,
              user.id,
            ],
          );

          return null;
        }

        await query(
          `UPDATE "User"
           SET "failedLogins" = 0, "lockedUntil" = NULL, "updatedAt" = now()
           WHERE id = $1`,
          [user.id],
        );

        // The sign in is written to the audit log, so the sessions page can
        // show who is online. The station role has no write right on the
        // activity log, so a failure here must never block the sign in.
        //
        // The time is the clock of the server and not the clock of the
        // database, because the session token is stamped with the clock of
        // the server too, and the two are compared to say whether a session
        // was ended after it was made.
        await logActivitySafe({
          userId: user.id,
          userName: user.name,
          action: "LOGIN",
          entityType: "User",
          entityId: user.id,
          createdAt: new Date(),
        });

        return {
          id: String(user.id),
          username: user.username,
          name: user.name,
          role: user.role,
          stationId: user.stationId,
        };
      },
    }),
  ],
  callbacks: {
    // The token and session callbacks come from the edge safe config, so
    // the middleware sees the same role the route handlers see.
    ...authConfig.callbacks,

    /*
     * The session is checked against the account on every request.
     *
     * This half of the auth setup runs on the Node runtime, so it can read
     * the account. It is what makes three things true at once:
     *
     *   - the role and the station on the session are the ones the account
     *     has now, so a change takes effect at once and not in eight hours;
     *   - an account that was disabled cannot keep working;
     *   - a session that the master administrator ended stops working, even
     *     though the token itself is still valid.
     */
    async session({ session, token }) {
      const next = copyAccountToSession(session, token);

      try {
        const account = await readAccount(Number(next.user?.id ?? 0));

        if (!account || !account.isActive) {
          return { ...next, user: undefined } as unknown as typeof next;
        }

        /*
         * The session ends when the account was signed out after the session
         * began.
         *
         * The token says when the session began, and the audit log says when
         * the account was last signed out. The issue time of the token cannot
         * be used for it: the token is written again on every request, so
         * that time moves forward all the time, and a session that was ended
         * would go on looking alive.
         *
         * The sign in in the audit log answers the same question, and it is
         * used as well, so the session still ends when the log is missing.
         */
        const signedOutAt = account.lastLogoutAt
          ? new Date(account.lastLogoutAt).getTime()
          : null;
        const startedAt = Number(token.sessionStartedAt ?? 0);
        const signedInAt = account.lastLoginAt
          ? new Date(account.lastLoginAt).getTime()
          : null;

        const endedAfterStart =
          signedOutAt !== null &&
          ((startedAt > 0 && signedOutAt > startedAt) ||
            (signedInAt !== null && signedOutAt > signedInAt));

        if (endedAfterStart) {
          return { ...next, user: undefined } as unknown as typeof next;
        }

        next.user.role = account.role;
        next.user.stationId = account.stationId;
        next.user.username = account.username;
        next.user.name = account.name;

        return next;
      } catch (error) {
        // The database is down. The page cannot be built without it anyway,
        // so the token is left as it is rather than signing everybody out.
        console.error("[auth] the account could not be read", error);
        return next;
      }
    },
  },
});
