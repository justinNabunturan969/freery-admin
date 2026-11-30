import type { Metadata } from "next";
import { MODE } from "@/lib/mode";
import { LoginForm } from "@/components/auth/LoginForm";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "Sign in",
};

/**
 * A place to come back to after signing in.
 *
 * The address arrives in the query string, so it is not trusted. Only a path
 * inside the console is followed: anything else, including a path that starts
 * with a second slash or a backslash, would send the person off to another
 * site the moment they signed in.
 */
function safeCallback(value: string | undefined): string | undefined {
  if (!value) return undefined;
  if (!value.startsWith("/")) return undefined;
  if (value.includes("\\")) return undefined;
  if (value.startsWith("//")) return undefined;
  return value;
}

/**
 * The sign in page.
 *
 * It is the front door of the console, and everybody who uses the console
 * comes through it: the master administrator, who manages the ferries, the
 * stations and the accounts, and the station administrator, who counts
 * passengers at their own station.
 *
 * The account that is signed in never stays on this page. The middleware sends
 * it to the page it belongs to, so the back button leaves the console instead
 * of coming back to a sign in form.
 */
export default async function LoginPage({
  searchParams,
}: {
  searchParams: Promise<{ error?: string; callbackUrl?: string }>;
}) {
  const { error, callbackUrl } = await searchParams;
  const counter = MODE === "counter";

  return (
    <main className="flex min-h-screen flex-col items-center justify-center px-4 py-10">
      <div className="w-full max-w-sm">
        <div className="mb-6 text-center">
          <img
            src="/logo/freery-logo.svg"
            alt="Freery"
            width={132}
            height={32}
            className="mx-auto h-8 w-auto"
          />
          <h1 className="mt-5 text-xl font-semibold tracking-tight text-ink-strong">
            {counter ? "Freery passenger counter" : "Freery admin console"}
          </h1>
          <p className="mt-1.5 text-sm leading-relaxed text-ink-muted">
            {counter
              ? "Station staff sign in to count passengers at their own station."
              : "Sign in to run the console. The master administrator manages the ferries, the stations and the accounts. A station administrator counts passengers at their own station."}
          </p>
        </div>

        <div className="rounded-2xl border border-line bg-white p-6 shadow-card">
          <LoginForm
            error={error}
            callbackUrl={safeCallback(callbackUrl)}
            mode={counter ? "counter" : "admin"}
          />
        </div>
      </div>
    </main>
  );
}
