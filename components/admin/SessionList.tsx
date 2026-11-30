"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { sendJson } from "@/lib/client";
import { Button } from "@/components/ui/primitives";
import { formatDateTime, timeAgo } from "@/components/ui/stats";

/**
 * One account and where its session stands.
 */
export interface LiveSession {
  id: number;
  username: string;
  name: string;
  role: string;
  stationName: string | null;
  lastLogin: string | null;
  lastLogout: string | null;
  /** True when the account is signed in at the moment. */
  signedIn: boolean;
}

/**
 * Who is signed in.
 *
 * The console now holds both the master administrator and the station
 * administrators, and more than one of them can be signed in at the same
 * time. This is the list of them.
 *
 * The master administrator can end somebody's session. The session is a
 * signed token, so the server cannot throw it away: it writes the account to
 * the audit log as signed out, and every request after that compares the
 * token with that entry, so the token stops working.
 */
export function SessionList({
  sessions,
  viewerRole,
  ownUserId,
}: {
  sessions: LiveSession[];
  viewerRole: string;
  ownUserId: string;
}) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const [message, setMessage] = useState<{
    tone: "good" | "bad";
    text: string;
  } | null>(null);

  const isManager = viewerRole === "ADMIN";
  const signedIn = sessions.filter((session) => session.signedIn);

  async function endSession(session: LiveSession) {
    const confirmed = window.confirm(
      `End the session of ${session.name}? They will be asked to sign in again the next time they open the console.`,
    );
    if (!confirmed) return;

    setMessage(null);
    const result = await sendJson("/api/admin/sessions", { id: session.id }, "POST");
    setMessage({
      tone: result.ok ? "good" : "bad",
      text: result.ok
        ? `The session of ${session.name} was ended.`
        : result.message,
    });
    if (result.ok) startTransition(() => router.refresh());
  }

  return (
    <div className="space-y-3">
      {message ? (
        <p
          role="status"
          className={`rounded-xl border px-3 py-2 text-sm leading-relaxed ${
            message.tone === "good"
              ? "border-[#c9e8db] bg-[#e8f6f0] text-[#066a49]"
              : "border-[#f3d3d1] bg-[#fdeceb] text-[#8f2c24]"
          }`}
        >
          {message.text}
        </p>
      ) : null}

      {signedIn.length === 0 ? (
        <p className="px-5 py-6 text-sm text-ink-muted">
          Nobody is signed in right now.
        </p>
      ) : (
        <ul className="space-y-2">
          {signedIn.map((session) => {
            const isOwn = String(session.id) === ownUserId;
            return (
              <li
                key={session.id}
                className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-line bg-white px-4 py-3"
              >
                <div className="min-w-0">
                  <p className="text-sm font-semibold text-ink-strong">
                    {session.name}
                    {isOwn ? (
                      <span className="ml-2 text-xs font-normal text-ink-faint">
                        (you)
                      </span>
                    ) : null}
                  </p>
                  <p className="text-xs text-ink-muted">
                    @{session.username} ·{" "}
                    {session.role === "ADMIN"
                      ? "Master administrator"
                      : "Station administrator"}
                    {session.stationName ? ` · ${session.stationName}` : ""}
                  </p>
                  <p className="text-xs text-ink-faint">
                    Signed in {session.lastLogin ? timeAgo(session.lastLogin) : "just now"}
                    {session.lastLogin ? ` · ${formatDateTime(session.lastLogin)}` : ""}
                  </p>
                </div>

                {isManager && !isOwn ? (
                  <Button
                    variant="secondary"
                    onClick={() => endSession(session)}
                    disabled={pending}
                    className="px-3 text-xs"
                  >
                    End the session
                  </Button>
                ) : null}
              </li>
            );
          })}
        </ul>
      )}

      <p className="px-5 pt-1 text-xs leading-relaxed text-ink-faint">
        A session is a signed token that lives for eight hours. Ending one
        writes the account to the audit log as signed out, and the token stops
        working at the next request.
      </p>
    </div>
  );
}
