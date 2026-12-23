import { PageIntro } from "@/components/ui/page-intro";
import Link from "next/link";
import { redirect } from "next/navigation";

import { MfaChallengeForm } from "@/components/domain/mfa-challenge-form";
import { getDurableIdentityAccountById } from "@/lib/identity/durable-accounts";
import { getCurrentSessionUser } from "@/lib/server/auth-session";

export default async function MfaChallengePage({ searchParams }: { searchParams: Promise<{next?: string}> }) {
  const audience = (await searchParams).next === "/admin/audience";
  const user = await getCurrentSessionUser();
  if (!user) redirect("/auth");
  const account = await getDurableIdentityAccountById(user.id);
  if (!account) redirect("/auth");
  if (account.mfaEnrollmentRequired || !account.mfaEnabled) redirect("/account/security/mfa/enroll");

  return (
    <div className="mx-auto max-w-2xl space-y-5 pb-10">
      <PageIntro
        eyebrow="Account security"
        title="Confirm MFA"
        description="Enter a six-digit authenticator code or one unused recovery code. Password-only sessions cannot access admin pages or admin APIs."
      />
      <section className="dd-panel p-4 sm:p-6">
        <MfaChallengeForm audience={audience} />
        <div className="mt-5 flex flex-wrap gap-3 border-t border-[var(--dd-border)] pt-4">
          <Link href="/profile" className="dd-button-secondary inline-flex items-center px-4 py-2 text-sm">
            Back to profile
          </Link>
        </div>
      </section>
    </div>
  );
}
