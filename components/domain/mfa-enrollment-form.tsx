"use client";

import { useActionState } from "react";
import Link from "next/link";

import { confirmMfaEnrollmentAction, type MfaActionState } from "@/app/account/security/mfa/actions";

const initialState: MfaActionState = { status: "idle" };

export function MfaEnrollmentForm() {
  const [state, action, pending] = useActionState(confirmMfaEnrollmentAction, initialState);

  return (
    <div className="space-y-5">
      {state.message ? (
        <div role="status" className={`rounded-xl p-4 text-sm ${state.status === "success" ? "bg-[var(--dd-teal-soft)] text-[var(--dd-teal)]" : "bg-[var(--dd-danger-soft)] text-[var(--dd-danger)]"}`}>
          {state.message}
        </div>
      ) : null}

      {state.status === "success" && state.recoveryCodes?.length ? (
        <section className="rounded-xl bg-[var(--dd-amber-soft)] p-4 text-[var(--dd-amber)]">
          <p className="text-sm font-semibold text-[var(--dd-amber)]">Recovery codes</p>
          <p className="mt-1 text-xs leading-5 text-[var(--dd-amber)]">Save these securely now. Each code works once, and they will not be shown again.</p>
          <div className="mt-4 grid gap-2 sm:grid-cols-2">
            {state.recoveryCodes.map((code) => (
              <code key={code} className="select-all break-all rounded-lg border border-[var(--dd-border)] bg-[var(--dd-panel)] px-3 py-2 text-sm text-[var(--dd-text)]">
                {code}
              </code>
            ))}
          </div>
          <Link href="/admin" className="mt-5 inline-flex dd-button-primary items-center px-5 py-2 text-sm">
            Continue to Admin Dashboard
          </Link>
        </section>
      ) : (
        <form action={action} className="space-y-4">
          <label className="block text-sm font-semibold text-[var(--dd-text)]">
            Six-digit code
            <input name="code" inputMode="numeric" pattern="[0-9\\s-]*" autoComplete="one-time-code" required className="dd-input mt-1.5 min-h-11 w-full px-3 py-2 text-base" />
          </label>
          <button disabled={pending} className="dd-button-primary items-center px-5 py-2 text-sm disabled:opacity-60">
            {pending ? "Confirming..." : "Confirm and enable MFA"}
          </button>
        </form>
      )}
    </div>
  );
}
