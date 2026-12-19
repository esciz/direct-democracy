import { hasAdminDashboardPermission } from "@/lib/admin/permissions";
import { PageIntro } from "@/components/ui/page-intro";
import Link from "next/link";
import { redirect } from "next/navigation";

import { changeCurrentPasswordFromForm, signOutCurrentUser } from "@/lib/auth/actions";
import { getDurableIdentityAccountById } from "@/lib/identity/durable-accounts";
import { getCurrentSessionUser } from "@/lib/server/auth-session";

export default async function ChangePasswordPage({ searchParams }: { searchParams?: Promise<{ error?: string }> }) {
  const query = await searchParams;
  const user = await getCurrentSessionUser();
  if (!user) redirect("/auth");
  const account = await getDurableIdentityAccountById(user.id);

  return (
    <div className="mx-auto max-w-2xl space-y-5 pb-10">
      <PageIntro
        eyebrow="Account security"
        title="Change your password"
        description={"Changing your password signs out your other sessions." +
          (account?.mustChangePassword ? " Change your temporary password before continuing." : "") +
          (account?.mfaEnrollmentRequired ? " Enroll your authenticator before using admin tools." : "")}
      />
      <section className="dd-panel p-4 sm:p-6">
        {query?.error ? (
          <p role="alert" className="mb-4 rounded-xl bg-[var(--dd-danger-soft)] p-4 text-sm text-[var(--dd-danger)]">
            The password could not be changed. Check your current password and use at least 12 characters.
          </p>
        ) : null}
        <form action={changeCurrentPasswordFromForm} className="space-y-4">
          <label className="block text-sm font-semibold">
            Current password
            <input name="currentPassword" type="password" autoComplete="current-password" required className="dd-input mt-1.5 min-h-11 w-full px-3 py-2 text-base" />
          </label>
          <label className="block text-sm font-semibold">
            New password <span className="font-normal text-[var(--dd-muted)]">(at least 12 characters)</span>
            <input name="nextPassword" type="password" autoComplete="new-password" required minLength={12} className="dd-input mt-1.5 min-h-11 w-full px-3 py-2 text-base" />
          </label>
          <label className="block text-sm font-semibold">
            Confirm new password
            <input name="confirmPassword" type="password" autoComplete="new-password" required minLength={12} className="dd-input mt-1.5 min-h-11 w-full px-3 py-2 text-base" />
          </label>
          <div className="flex flex-wrap gap-3">
            <button className="dd-button-primary px-5 py-2 text-sm">Change password</button>
            {hasAdminDashboardPermission(user, "dataops.view") ? (
              <Link href="/admin/operations" className="dd-button-secondary inline-flex items-center px-4 py-2 text-sm">
                Admin console
              </Link>
            ) : (
              <Link href="/profile" className="dd-button-secondary inline-flex items-center px-4 py-2 text-sm">
                Back to profile
              </Link>
            )}
          </div>
        </form>
        <form action={signOutCurrentUser} className="mt-5">
          <button className="rounded-md py-2 text-sm font-semibold text-[var(--dd-blue)] hover:underline">Sign out instead</button>
        </form>
      </section>
    </div>
  );
}
