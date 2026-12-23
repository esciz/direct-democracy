import { redirect } from "next/navigation";

import Link from "next/link";
import { AudienceSignIn, AuthEntryClient } from "@/components/domain/auth-entry-client";
import { Logo } from "@/components/ui/brand-logo";
import { DEV_ONLY_AUTH_ENABLED } from "@/lib/auth/constants";
import { isGuestUser } from "@/lib/auth/session";
import { getCurrentSessionUser } from "@/lib/server/auth-session";

export default async function AuthPage({ searchParams }: { searchParams: Promise<{ view?: string; next?: string }> }) {
  const { view, next } = await searchParams;
  const destination = typeof next === "string" && next.startsWith("/") ? next : "";
  const signIn = view === "sign-in" || Boolean(destination);
  const currentUser = await getCurrentSessionUser();

  if (destination === "/admin/audience") {
    const switching = !!currentUser && !isGuestUser(currentUser);
    return (
      <section className="mx-auto max-w-md py-8 sm:py-14">
        <div className="dd-panel space-y-5 p-5 sm:p-7">
          <div className="space-y-2">
            <p className="text-xs font-bold uppercase tracking-widest text-[var(--dd-teal)]">Private analytics</p>
            <h1 className="text-2xl font-bold tracking-tight text-[var(--dd-text)]">
              {switching ? "Switch to an admin account" : "Admin sign-in"}
            </h1>
            <p className="text-sm leading-6 text-[var(--dd-muted)]">
              Sign in with a verified administrator account, then confirm your authenticator code to see audience and return visits.
            </p>
            {switching && <p className="dd-panel-muted rounded-xl p-3 text-sm leading-5">
              Signing in replaces your current session in this browser. To keep both accounts open, use a separate private window.
            </p>}
          </div>
          <AudienceSignIn />
          <Link href="/" className="inline-block text-sm font-semibold text-[var(--dd-blue)]">
            {switching ? "Keep my current account" : "Back to home"}
          </Link>
        </div>
      </section>
    );
  }

  if (currentUser && !isGuestUser(currentUser)) {
    redirect("/");
  }

  return (
    <div className="mx-auto max-w-6xl space-y-8 py-8">
      <div className="grid gap-8 lg:grid-cols-[minmax(0,0.95fr)_minmax(420px,0.75fr)] lg:items-start">
        <section className="dd-panel relative overflow-hidden rounded-[2.2rem] p-6 sm:p-8 lg:sticky lg:top-32">
          <div className="pointer-events-none absolute inset-0 bg-[radial-gradient(circle_at_top_left,rgba(52,211,153,0.18),transparent_30%),radial-gradient(circle_at_bottom_right,rgba(34,211,238,0.14),transparent_30%)]" />
          <div className="relative">
            <Logo size="md" darkSurface />
            <p className="mt-8 text-xs font-semibold uppercase tracking-[0.2em] text-emerald-200">CIVIC CLARITY FOR REAL LIFE</p>
            <h2 className="mt-3 text-4xl font-semibold tracking-tight text-slate-50 sm:text-5xl">
              Know what&apos;s happening, who&apos;s responsible, and what you can do next.
            </h2>
            <p className="mt-4 max-w-xl text-base leading-8 text-slate-300">
              Direct Democracy turns local issues, elections, officials, and public action into one clear civic dashboard so you can follow what matters without sorting through noise.
            </p>
            <div className="mt-6 grid gap-3 sm:grid-cols-3">
              {[
                ["Track", "Follow issues, officials, candidates, and civic actions in one place."],
                ["Compare", "See positions, records, and community priorities side by side."],
                ["Act", "Vote, message, sign, attend, or share when there’s a real next step."],
              ].map(([title, body]) => (
                <div key={title} className="rounded-[1.35rem] border border-white/10 bg-white/[0.04] p-4">
                  <p className="font-semibold text-slate-50">{title}</p>
                  <p className="mt-2 text-sm leading-6 text-slate-400">{body}</p>
                </div>
              ))}
            </div>
            <p className="mt-6 rounded-2xl border border-amber-300/20 bg-amber-500/10 p-4 text-sm leading-6 text-amber-100">
              Private beta. Not a government voting system.
            </p>
          </div>
        </section>

        <AuthEntryClient key={String(signIn)} demoEnabled={DEV_ONLY_AUTH_ENABLED} signIn={signIn} destination={destination} />
      </div>

      <section className="dd-panel rounded-[2rem] p-5 sm:p-6">
        <div className="grid gap-3 md:grid-cols-3">
          {[
            ["1. Create your account", "Start with a normal login so your saved items, verification status, and feedback stay attached to you."],
            ["2. Pick your Nevada context", "Choose the community and issues you want the beta to prioritize while broader state coverage grows."],
            ["3. Verify when needed", "Nevada voter and residency verification unlock voter-only actions after official-source review."],
          ].map(([title, body]) => (
            <div key={title} className="rounded-[1.35rem] border border-white/10 bg-white/[0.04] p-4">
              <p className="text-sm font-semibold text-slate-50">{title}</p>
              <p className="mt-2 text-sm leading-6 text-slate-400">{body}</p>
            </div>
          ))}
        </div>
      </section>
    </div>
  );
}
