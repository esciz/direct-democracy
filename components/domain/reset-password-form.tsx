"use client";

import Link from "next/link";
import { useActionState } from "react";
import { resetAccountPassword, type AuthFormState } from "@/lib/auth/actions";

export function ResetPasswordForm({ token }: { token: string }) {
  const [state, action, pending] = useActionState(resetAccountPassword, { status: "idle" } as AuthFormState);
  if (!token) return <div className="space-y-4"><p className="text-sm text-[var(--dd-amber)]">This reset link is invalid. Request a new link from the sign-in page.</p><Link href="/auth" className="font-semibold text-[var(--dd-blue)] hover:underline">Back to sign in</Link></div>;
  return <form action={action} className="space-y-4">
    <input type="hidden" name="token" value={token} />
    {state.message ? <p role="status" aria-live="polite" className={`rounded-xl p-4 text-sm ${state.status === "success" ? "bg-[var(--dd-teal-soft)] text-[var(--dd-teal)]" : "bg-[var(--dd-danger-soft)] text-[var(--dd-danger)]"}`}>{state.message}</p> : null}
    {state.status !== "success" ? <>
      <label className="block space-y-2 text-sm font-semibold text-[var(--dd-text)]"><span>New password</span><input name="password" type="password" autoComplete="new-password" required minLength={8} maxLength={256} className="dd-input min-h-11 w-full px-3 py-2 text-base" aria-describedby={state.fieldErrors?.password ? "reset-password-error" : undefined} /></label>
      {state.fieldErrors?.password ? <p id="reset-password-error" className="text-sm text-[var(--dd-danger)]">{state.fieldErrors.password}</p> : null}
      <label className="block space-y-2 text-sm font-semibold text-[var(--dd-text)]"><span>Confirm new password</span><input name="confirmPassword" type="password" autoComplete="new-password" required minLength={8} maxLength={256} className="dd-input min-h-11 w-full px-3 py-2 text-base" aria-describedby={state.fieldErrors?.confirmPassword ? "reset-confirm-error" : undefined} /></label>
      {state.fieldErrors?.confirmPassword ? <p id="reset-confirm-error" className="text-sm text-[var(--dd-danger)]">{state.fieldErrors.confirmPassword}</p> : null}
      <button type="submit" disabled={pending} className="dd-button-primary min-h-11 w-full px-5 py-2 text-sm disabled:opacity-60">{pending ? "Resetting…" : "Reset password"}</button>
    </> : null}
    <Link href="/auth" className="inline-block text-sm font-semibold text-[var(--dd-blue)] hover:underline">Back to sign in</Link>
  </form>;
}
