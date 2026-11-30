import { redirect } from "next/navigation";
import { auth } from "@/lib/auth";
import { MODE, homePathForRole } from "@/lib/mode";

export const dynamic = "force-dynamic";

/**
 * The front door.
 *
 * The station process lands on the counting screen. The head station console
 * lands each account on the page that belongs to it: the fleet for the master
 * administrator, the counting screen for a station administrator. The
 * middleware has already made sure the visitor is signed in before it gets
 * here.
 */
export default async function Home() {
  const session = await auth();
  const role = session?.user?.role;

  redirect(MODE === "counter" ? "/counter" : homePathForRole(role));
}
