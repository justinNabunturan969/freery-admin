import { redirect } from "next/navigation";
import { auth } from "@/lib/auth";
import { MODE } from "@/lib/mode";
import { isMasterAdmin } from "@/lib/mode";
import { AdminShell } from "@/components/admin/AdminShell";
import { COUNTER_LINKS } from "@/components/admin/AdminNav";
import { ConsoleTabProvider } from "@/components/console/ConsoleTabProvider";

export const dynamic = "force-dynamic";

/**
 * The console shell.
 *
 * One codebase, one shell. The master administrator and the station
 * administrator sign in to the same console: the master administrator gets the
 * whole of it, and the station administrator gets the station's own sections —
 * the counting screen, the fleet read only and the accounts of its own
 * station. The same console runs as the station app at the counter, where the
 * station administrator does the counting.
 *
 * The two are the same page at any width. Nothing is laid out for a phone:
 * the bar reflows into the drawer when the screen is narrow, the cards
 * reflow into one column, and the page stays the same page.
 *
 * The provider is around both shells, so the top bar can reach the Ferries and
 * Stations card that lives in the page. That is what lets "Station management"
 * in the bar swap the card in place instead of opening another page.
 */
export default async function ConsoleLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  const session = await auth();
  const user = session?.user;

  /*
   * A session that is not good enough does not get a page.
   *
   * The middleware checks the token, which lives for eight hours. The session
   * itself is checked against the account on every request, so an account
   * that was disabled, or a session the master administrator ended, is sent
   * back to the sign in page instead of being given an empty console.
   */
  if (!user) redirect("/login");

  /*
   * The station view.
   *
   * It is the station app at the counter, and it is also what a station
   * administrator gets in the head station console. The sections are the
   * station's own: the counting screen is their job, and the fleet and the
   * stations are read only for them.
   */
  if (MODE === "counter" || !isMasterAdmin(user?.role)) {
    return (
      <ConsoleTabProvider>
        <AdminShell
          userName={user?.name ?? "Signed in"}
          userRole={user?.role ?? ""}
          userUsername={user?.username ?? ""}
          viewLabel="Station view"
          links={COUNTER_LINKS}
          footerNote="Live operations data"
        >
          {children}
        </AdminShell>
      </ConsoleTabProvider>
    );
  }

  return (
    <ConsoleTabProvider>
      <AdminShell
        userName={user?.name ?? "Signed in"}
        userRole={user?.role ?? ""}
        userUsername={user?.username ?? ""}
      >
        {children}
      </AdminShell>
    </ConsoleTabProvider>
  );
}
