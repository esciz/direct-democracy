"use client";

import { useActionState } from "react";
import Link from "next/link";

import { confirmMfaChallengeAction, type MfaActionState } from "@/app/account/security/mfa/actions";

const initialState: MfaActionState = { status: "idle" };

export function MfaChallengeForm({ audience = false }: { audience?: boolean }) {
  const [state, action, pending] = useActionState(confirmMfaChallengeAction, initialState);

  return (
    <div className="space-y-5">
      {state.message ? (
        <div role="status" className={`rounded-xl p-4 text-sm ${state.status === "success" ? "bg-[var(--dd-teal-soft)] text-[var(--dd-teal)]" : "bg-[var(--dd-danger-soft)] text-[var(--dd-danger)]"}`}>
          {state.message}
        </div>
      ) : null}
      {state.status === "success" ? (
        <Link href="/admin" className="inline-flex dd-button-primary items-center px-5 py-2 text-sm">
          Continue to Admin Dashboard
        </Link>
      ) : (
        <form action={action} className="space-y-4">
          {audience && <input type="hidden" name="destination" value="/admin/audience" />}
          <label className="block text-sm font-semibold text-[var(--dd-text)]">
            Authenticator or recovery code
            <input name="code" autoComplete="one-time-code" required className="dd-input mt-1.5 min-h-11 w-full px-3 py-2 text-base" />
          </label>
          <button disabled={pending} className="dd-button-primary items-center px-5 py-2 text-sm disabled:opacity-60">
            {pending ? "Confirming..." : "Confirm MFA"}
          </button>
        </form>
      )}
    </div>
  );
}
